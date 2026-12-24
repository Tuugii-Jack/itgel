/**
 * Гар нөөц (manual.sh), унших холболт (read.sh). Зөвхөн локал PostgreSQL 17, production-д хүрэхгүй.
 *   ITGEL_BACKUP_TEST_DATABASE_URL — migration, seed хийсэн ЛОКАЛ сан.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';

const source = new URL(process.env.ITGEL_BACKUP_TEST_DATABASE_URL ?? 'http://missing');
if (!['localhost', '127.0.0.1'].includes(source.hostname)) throw new Error('ITGEL_BACKUP_TEST_DATABASE_URL-д локал PostgreSQL 17 заана уу.');
const here = fileURLToPath(new URL('.', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'itgel-manual-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

/** Терминалд үлдсэн өөр сангийн хаяг: скрипт үүнийг биш, заасан файлыг л ашиглах ёстой. */
const otherDatabase = 'postgresql://itgel:itgel@127.0.0.1:1/oor_san';
let files = 0;
const run = (script, url, args = []) => {
  const env = join(dir, `env-${(files += 1)}`);
  writeFileSync(env, `DIRECT_URL=${url}\n`);
  const result = spawnSync(join(here, script), script === 'manual.sh' ? [env] : args, { encoding: 'utf8', env: { ...process.env, DIRECT_URL: otherDatabase, HOME: dir, ENV_FILE: env, PGSSLMODE: 'disable' } });
  return { code: result.status, output: result.stdout + result.stderr };
};
/** Production-ы тохиргоотой адил: Prisma-ийн параметр psql-д очвол холболт унана. */
const withPrisma = `${source.href}?pgbouncer=true&connection_limit=1`;

test('read.sh уншина, гэхдээ юу ч бичиж чадахгүй', () => {
  const read = run('read.sh', withPrisma, ['-At', '-c', 'SHOW transaction_read_only', '-c', 'SELECT count(*) > 0 FROM "Setting"']);
  assert.equal(read.code, 0, read.output);
  assert.match(read.output, /^on\nt$/m);
  for (const sql of ['DELETE FROM "Setting"', 'CREATE TABLE x (id int)', 'UPDATE "Setting" SET phone = phone']) {
    const write = run('read.sh', withPrisma, ['-c', sql]);
    assert.notEqual(write.code, 0, sql);
    assert.match(write.output, /read-only transaction/);
  }
});

test('нээлтийн тоо, төлсөн ч шинэ захиалгын асуулга read-only холболтоор ажиллана', () => {
  const scripts = join(here, '../../backend/scripts');
  for (const args of [['-f', join(scripts, 'paid-but-new.sql')], ['-f', join(scripts, 'ready-stock-mismatch.sql')], ['-f', join(scripts, 'launch-counts.sql')], ['-v', 'since=2026-01-01', '-f', join(scripts, 'launch-counts.sql')]]) {
    const result = run('read.sh', withPrisma, args);
    assert.equal(result.code, 0, result.output);
  }
});

test('Setting мөр байхгүй бол тоо 0 гарахгүй, алдаа өгнө', () => {
  const name = `itgel_no_setting_${Date.now()}`;
  const admin = (text, target = source.href) => spawnSync('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', target], { encoding: 'utf8', input: text });
  const empty = new URL(source); empty.pathname = `/${name}`;
  assert.equal(admin(`CREATE DATABASE ${name}`).status, 0);
  try {
    const schema = spawnSync('pg_dump', ['--schema-only', '--no-owner', '--no-privileges', source.href], { encoding: 'utf8', maxBuffer: 64e6 });
    assert.equal(admin(schema.stdout, empty.href).status, 0);
    const result = run('read.sh', empty.href, ['-f', join(here, '../../backend/scripts/launch-counts.sql')]);
    assert.notEqual(result.code, 0, result.output);
    assert.match(result.output, /Setting/);
    assert.doesNotMatch(result.output, /Цуцлагдах болзолтой/);
  } finally {
    admin(`DROP DATABASE ${name}`);
  }
});

test('transaction pooler, буруу хаягт зогсоно; нууц үг хэвлэхгүй', () => {
  for (const [url, reason] of [['postgresql://u:hunter2secret@aws-0-x.pooler.supabase.com:6543/postgres?pgbouncer=true', /6543/], ['postgresql://u:hunter2secret@127.0.0.1:1/postgres', /холбогдох/], ['hunter2secret', /уншигдсангүй/]]) {
    const result = run('manual.sh', url);
    assert.notEqual(result.code, 0);
    if (!/суугаагүй/.test(result.output)) assert.match(result.output, reason);
    assert.ok(!result.output.includes('hunter2secret'));
  }
});

const initdb = spawnSync('initdb', ['--version'], { encoding: 'utf8' });
const server17 = Number(/\d+/.exec(initdb.stdout ?? '')?.[0] ?? 0) >= 17;
test('manual.sh: нөөцлөөд, сэргээж, тулгаад, түр санг устгана', { skip: server17 ? false : 'PostgreSQL 17-ын сервер суугаагүй' }, () => {
  const sql = (text) => spawnSync('psql', ['-X', '-q', '-At', source.href, '-c', text], { encoding: 'utf8' });
  const order = sql('SELECT id FROM "Order" LIMIT 1').stdout.trim();
  if (order) sql(`INSERT INTO "QpayInvoice" (id, "orderId", amount, account) VALUES ('manual-test', '${order}', 1, 'shop') ON CONFLICT DO NOTHING`);
  const result = run('manual.sh', withPrisma);
  assert.equal(result.code, 0, result.output);
  assert.match(result.output, /Амжилттай: .*бүгд таарлаа/);
  const [file] = readdirSync(join(dir, 'itgel-backups'));
  assert.equal(statSync(join(dir, 'itgel-backups', file)).mode & 0o777, 0o600);
  assert.deepEqual(readdirSync(process.env.TMPDIR ?? '/tmp').filter((name) => name.startsWith('itgel-manual.')), []);
});
