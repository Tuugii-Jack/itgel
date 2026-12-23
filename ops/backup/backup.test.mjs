/**
 * Нөөцлөх → шифрлэх → илгээх → татах → сэргээх бүтэн урсгал. Secret, жинхэнэ R2, production ашиглахгүй.
 *   ITGEL_BACKUP_TEST_DATABASE_URL — migration, seed хийсэн ЛОКАЛ PostgreSQL 17 (superuser).
 * psql, pg_dump, pg_restore (17), age, aws PATH-д байх ёстой.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const admin = new URL(process.env.ITGEL_BACKUP_TEST_DATABASE_URL ?? 'http://missing');
if (!['localhost', '127.0.0.1'].includes(admin.hostname)) throw new Error('ITGEL_BACKUP_TEST_DATABASE_URL-д локал PostgreSQL 17 заана уу.');
const here = fileURLToPath(new URL('.', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'itgel-backup-test-'));
const objects = new Map();
const readerPassword = randomBytes(12).toString('hex');
const restoreDb = `itgel_restore_${Date.now()}`;
let endpoint;
let storage;
let storageStatus = 200;
let publicKey;

const dbUrl = (database, user = admin.username, password = admin.password) => {
  const url = new URL(admin);
  Object.assign(url, { username: user, password, pathname: `/${database}` });
  return url.href;
};

function run(command, args, env = {}, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, { env: { ...process.env, PGSSLMODE: 'disable', ...env } });
    let output = '';
    child.stdout.on('data', (chunk) => { output += chunk; });
    child.stderr.on('data', (chunk) => { output += chunk; });
    child.on('error', reject);
    child.on('close', (code) => resolve({ code, output }));
    child.stdin.end(input);
  });
}
const sql = async (url, text) => {
  const result = await run('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', url, '-c', text]);
  assert.equal(result.code, 0, result.output);
  return result.output.trim();
};
const source = admin.pathname.slice(1);
const backupEnv = () => ({
  BACKUP_DATABASE_URL: dbUrl(source, 'backup_reader', readerPassword),
  BACKUP_AGE_RECIPIENT: publicKey,
  BACKUP_R2_ENDPOINT: endpoint,
  BACKUP_R2_BUCKET: 'itgel-db-backup',
  AWS_ACCESS_KEY_ID: 'test-id',
  AWS_SECRET_ACCESS_KEY: 'test-secret',
  RUNNER_TEMP: dir,
});
const backup = (env = {}) => run(join(here, 'backup.sh'), [], { ...backupEnv(), ...env });
const restore = (...args) => run(join(here, 'restore.sh'), args);

before(async () => {
  storage = createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const key = new URL(req.url, 'http://x').pathname;
      if (storageStatus !== 200) {
        res.writeHead(storageStatus, { 'Content-Type': 'application/xml' });
        return res.end('<Error><Code>AccessDenied</Code><Message>x</Message></Error>');
      }
      if (req.method === 'PUT') {
        const body = Buffer.concat(chunks);
        objects.set(key, body);
        res.writeHead(200, { ETag: `"${createHash('md5').update(body).digest('hex')}"` });
        return res.end();
      }
      const body = objects.get(key);
      res.writeHead(body ? 200 : 404, body ? { 'Content-Length': body.length } : {});
      return res.end();
    });
  });
  await new Promise((resolve) => storage.listen(0, '127.0.0.1', resolve));
  endpoint = `http://127.0.0.1:${storage.address().port}`;
  const keygen = await run('age-keygen', ['-o', join(dir, 'key.txt')]);
  assert.equal(keygen.code, 0, keygen.output);
  publicKey = /age1[a-z0-9]+/.exec(readFileSync(join(dir, 'key.txt'), 'utf8'))[0];
  // 16-р тэмдэглэлд хүнд өгсөн SQL-ийн яг адил эрх.
  await sql(admin.href, `DROP ROLE IF EXISTS backup_reader`);
  await sql(admin.href, `CREATE ROLE backup_reader LOGIN PASSWORD '${readerPassword}' BYPASSRLS`);
  await sql(admin.href, 'GRANT pg_read_all_data TO backup_reader');
  await sql(admin.href, 'ALTER ROLE backup_reader SET default_transaction_read_only = on');
  await sql(admin.href, `CREATE DATABASE ${restoreDb}`);
});
after(async () => {
  await sql(admin.href, `DROP DATABASE IF EXISTS ${restoreDb}`);
  await sql(admin.href, 'DROP ROLE IF EXISTS backup_reader');
  storage.closeAllConnections();
  storage.close();
  rmSync(dir, { recursive: true, force: true });
});

test('нөөцөлж, шифрлэж, илгээгээд хоосон локал санд сэргээхэд бүх мөр таарна', async () => {
  const made = await backup();
  assert.equal(made.code, 0, made.output);
  assert.equal(objects.size, 1);
  const [[key, body]] = objects;
  assert.match(key, /^\/itgel-db-backup\/daily\/itgel-\d{8}T\d{6}Z\.tar\.age$/);
  assert.equal(body.subarray(0, 21).toString(), 'age-encryption.org/v1');

  // Нээлттэй лог: өгөгдөл, нууц үг, сангийн хаяг, мөрийн тоо гарахгүй.
  const phone = await sql(admin.href, `SELECT phone FROM "Customer" WHERE phone IS NOT NULL LIMIT 1`);
  for (const secret of [phone, readerPassword, admin.hostname, 'PostgreSQL custom database dump']) {
    assert.ok(!made.output.includes(secret), `логт гарсан: ${secret}`);
    assert.ok(!body.includes(secret), `шифрлээгүй байна: ${secret}`);
  }
  // Түр хавтсанд шифрлээгүй хуулбар үлдэхгүй.
  assert.deepEqual(readdirSync(dir).filter((name) => name.startsWith('itgel-backup.')), []);

  const file = join(dir, 'backup.tar.age');
  writeFileSync(file, body);
  const restored = await restore(file, join(dir, 'key.txt'), dbUrl(restoreDb));
  assert.equal(restored.code, 0, restored.output);
  console.log(restored.output);
  for (const table of ['Order', 'Payment', 'Customer', '_prisma_migrations']) {
    assert.equal(await sql(dbUrl(restoreDb), `SELECT count(*) FROM "${table}"`), await sql(admin.href, `SELECT count(*) FROM "${table}"`));
  }
  // Мөрийн тоо төдийгүй агуулга, constraint ч ижил.
  const digest = `SELECT md5(string_agg(p::text, '|' ORDER BY id)) FROM "Payment" p`;
  assert.equal(await sql(dbUrl(restoreDb), digest), await sql(admin.href, digest));
  const constraints = `SELECT count(*) FROM pg_constraint WHERE connamespace = 'public'::regnamespace`;
  assert.equal(await sql(dbUrl(restoreDb), constraints), await sql(admin.href, constraints));

  const again = await restore(file, join(dir, 'key.txt'), dbUrl(restoreDb));
  assert.notEqual(again.code, 0);
  assert.match(again.output, /хоосон биш/);
});

test('нөөцлөх эрх нь сан руу бичиж чадахгүй', async () => {
  const result = await run('psql', ['-X', '-At', dbUrl(source, 'backup_reader', readerPassword), '-c', 'SET default_transaction_read_only = off', '-c', 'DELETE FROM "Payment"']);
  assert.notEqual(result.code, 0);
  assert.match(result.output, /permission denied/);
});

test('буруу тохиргоо, алдаа бүрд улаан болж, юу ч илгээхгүй', async () => {
  const privateKey = /AGE-SECRET-KEY-\S+/.exec(readFileSync(join(dir, 'key.txt'), 'utf8'))[0];
  const cases = [
    [{ BACKUP_AGE_RECIPIENT: privateKey }, /ХУВИЙН түлхүүр/],
    [{ BACKUP_AGE_RECIPIENT: '' }, /BACKUP_AGE_RECIPIENT/],
    [{ BACKUP_AGE_RECIPIENT: 'age1notarealkey' }, /шифрлэлт амжилтгүй/],
    [{ BACKUP_DATABASE_URL: 'postgresql://u:p@aws-0-x.pooler.supabase.com:6543/postgres' }, /Session pooler/],
    [{ BACKUP_DATABASE_URL: 'postgresql://postgres:p@db.abc.supabase.co:5432/postgres' }, /IPv6/],
    [{ BACKUP_DATABASE_URL: dbUrl(source, 'backup_reader', 'wrong-password-123') }, /холбогдох/],
  ];
  const before = objects.size;
  for (const [env, message] of cases) {
    const result = await backup(env);
    assert.notEqual(result.code, 0);
    assert.match(result.output, message);
    for (const secret of [privateKey, 'wrong-password-123', admin.hostname, 'backup_reader', 'supabase.com:', 'abc.supabase']) {
      assert.ok(!result.output.includes(secret), `логт гарсан: ${secret}`);
    }
  }
  assert.equal(objects.size, before);
});

test('RLS-ийг тойрох эрхгүй бол дутуу хуулбар хийхгүй, алдаа өгнө', async () => {
  await sql(admin.href, 'ALTER ROLE backup_reader NOBYPASSRLS');
  try {
    const before = objects.size;
    const result = await backup();
    assert.notEqual(result.code, 0);
    assert.equal(objects.size, before);
  } finally {
    await sql(admin.href, 'ALTER ROLE backup_reader BYPASSRLS');
  }
});

test('Payment хоосон бол алдаа; R2 татгалзвал алдаа', async () => {
  const empty = `${restoreDb}_empty`;
  await sql(admin.href, `CREATE DATABASE ${empty}`);
  try {
    const schema = await run('pg_dump', ['--schema-only', '--no-owner', '--no-privileges', admin.href]);
    const loaded = await run('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', dbUrl(empty)], {}, schema.output);
    assert.equal(loaded.code, 0, loaded.output);
    const result = await backup({ BACKUP_DATABASE_URL: dbUrl(empty, 'backup_reader', readerPassword) });
    assert.notEqual(result.code, 0);
    assert.match(result.output, /хоосон байна/);
  } finally {
    await sql(admin.href, `DROP DATABASE ${empty}`);
  }
  storageStatus = 403;
  try {
    const result = await backup();
    assert.notEqual(result.code, 0);
    assert.match(result.output, /R2 руу илгээж чадсангүй/);
    assert.ok(!result.output.includes(endpoint));
  } finally {
    storageStatus = 200;
  }
});

test('сэргээх скрипт алсын санд ажиллахгүй, буруу түлхүүрээр тайлахгүй', async () => {
  const file = join(dir, 'other.tar.age');
  writeFileSync(file, [...objects.values()][0]);
  for (const target of ['postgresql://u:p@aws-0-x.pooler.supabase.com:5432/postgres', 'postgresql://localhost:p@db.example.invalid/x']) {
    const remote = await restore(file, join(dir, 'key.txt'), target);
    assert.notEqual(remote.code, 0);
    assert.match(remote.output, /зөвхөн локал/);
  }
  await run('age-keygen', ['-o', join(dir, 'wrong.txt')]);
  const fresh = `${restoreDb}_key`;
  await sql(admin.href, `CREATE DATABASE ${fresh}`);
  try {
    const wrong = await restore(file, join(dir, 'wrong.txt'), dbUrl(fresh));
    assert.notEqual(wrong.code, 0);
    assert.match(wrong.output, /түлхүүр таарахгүй/);
  } finally {
    await sql(admin.href, `DROP DATABASE ${fresh}`);
  }
});
