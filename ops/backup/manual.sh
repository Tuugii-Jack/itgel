#!/usr/bin/env bash
# Гар нөөц: production санг УНШИЖ, файлд хадгалаад, түр локал санд сэргээж, хүснэгт бүрийн мөрийг тулгана.
#   ops/backup/manual.sh [backend/.env.production.local]
# Production-д юу ч бичихгүй: тоолол, dump хоёулаа READ ONLY transaction. Хаяг, нууц үг, хэрэглэгчийн мэдээлэл хэвлэхгүй. Файл ~/itgel-backups-д.
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
env_file="${1:-$here/backend/.env.production.local}"
. "$here/ops/backup/connect.sh"
need pg_dump pg_restore initdb pg_ctl
[ "$(pg_dump --version | grep -oE '[0-9]+' | head -1)" -ge 17 ] || fail "pg_dump 17 ба түүнээс дээш хэрэгтэй."

work="$(mktemp -d "${TMPDIR:-/tmp}/itgel-manual.XXXXXX")"
local_db() { env -u PGPASSWORD PGHOST=127.0.0.1 PGPORT="$port" PGUSER=itgel PGDATABASE=postgres PGSSLMODE=disable "$@"; }
finish() { [ -f "$work/pg/postmaster.pid" ] && pg_ctl -D "$work/pg" -m immediate stop > /dev/null 2>&1; rm -rf "$work"; }
trap finish EXIT; trap 'exit 1' INT TERM

echo "1/4 Dump ба мөрийн тоог нэг агшнаас авч байна"
export BACKUP_WORK="$work"
psql -X -q -A -t -v ON_ERROR_STOP=1 -v counts="$work/counts.tsv" > "$work/psql.out" 2> "$work/psql.err" <<'SQL' || {
SET row_security = off;
BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;
SELECT pg_export_snapshot() AS snapshot \gset
\setenv BACKUP_SNAPSHOT :snapshot
\! pg_dump --format=custom --schema=public --no-owner --no-privileges --snapshot="$BACKUP_SNAPSHOT" --file="$BACKUP_WORK/database.dump" 2> "$BACKUP_WORK/dump.err"; echo $? > "$BACKUP_WORK/dump.rc"
\o :counts
SELECT format('SELECT %L || E''\t'' || count(*) FROM public.%I', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C" \gexec
\o
COMMIT;
SQL
  grep -oE '(password authentication failed|Tenant or user not found|could not translate host name|timeout expired|Connection refused|Network is unreachable|No route to host|permission denied|row-level security|SSL)' "$work/psql.err" | sort -u | head -5 >&2 || true
  fail "сантай холбогдох эсвэл унших үед алдаа гарлаа."
}
[ "$(cat "$work/dump.rc" 2> /dev/null)" = 0 ] || {
  grep -oE '(server version mismatch|permission denied for [a-z]+|row-level security|No space left|authentication failed)' "$work/dump.err" | sort -u | head -5 >&2 || true
  fail "pg_dump амжилтгүй."
}

echo "2/4 Файлыг шалгаж байна"
[ -s "$work/database.dump" ] || fail "dump хоосон байна."
pg_restore --list "$work/database.dump" > "$work/toc.all" 2> /dev/null || fail "pg_restore файлыг уншиж чадсангүй."
for table in Order Payment Customer QpayInvoice ProductRound; do
  grep -qE " TABLE DATA public $table " "$work/toc.all" || fail "dump-д $table хүснэгт алга."
  awk -F '\t' -v t="$table" '$1 == t && $2 > 0 { ok = 1 } END { exit !ok }' "$work/counts.tsv" || fail "$table хүснэгт хоосон байна."
done

echo "3/4 Түр локал санд сэргээж байна"
port="$(node -e 'const s = require("node:net").createServer().listen(0, "127.0.0.1", () => { console.log(s.address().port); s.close(); })')"
initdb -D "$work/pg" -U itgel --auth=trust -E UTF8 --locale=C > /dev/null 2>&1 || fail "түр сан үүссэнгүй."
pg_ctl -D "$work/pg" -l "$work/pg.log" -w -o "-c listen_addresses=127.0.0.1 -c port=$port -c unix_socket_directories=''" start > /dev/null || fail "түр сан ассангүй."
# Хандах дүрэм (policy) нь Supabase-ийн эдгээр эрхийг нэрлэж болно.
local_db psql -X -q -v ON_ERROR_STOP=1 -c 'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role' > /dev/null
grep -vE ' SCHEMA - public | COMMENT - SCHEMA public ' "$work/toc.all" > "$work/toc"
local_db pg_restore --use-list="$work/toc" --no-owner --no-privileges --single-transaction --exit-on-error --dbname=postgres "$work/database.dump" 2> "$work/restore.err" || {
  grep -oE '(extension "[a-z_-]+" is not available|schema "[a-z_]+" does not exist|role "[a-z_]+" does not exist|type "[A-Za-z_.]+" does not exist|function [a-z_.]+)' "$work/restore.err" | sort -u | head -5 >&2 || true
  fail "сэргээж чадсангүй."
}

echo "4/4 Мөрийн тоог тулгаж байна"
local_db psql -X -q -A -t -v ON_ERROR_STOP=1 > "$work/restored.tsv" <<'SQL'
SELECT format('SELECT %L || E''\t'' || count(*) FROM public.%I', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C" \gexec
SQL
printf '%-32s %10s %10s\n' "table" "production" "restored"
join -t "$(printf '\t')" -a 1 -a 2 -e '-' -o 0,1.2,2.2 "$work/counts.tsv" "$work/restored.tsv" | awk -F '\t' '{ printf "%-32s %10s %10s%s\n", $1, $2, $3, ($2 == $3 ? "" : "   ЗӨРҮҮ") }'
cmp -s "$work/counts.tsv" "$work/restored.tsv" || fail "мөрийн тоо зөрсөн. Файлыг хадгалсангүй."

mkdir -p "$HOME/itgel-backups"
target="$HOME/itgel-backups/itgel-prod-$(date +%Y%m%d-%H%M%S).dump"
mv "$work/database.dump" "$target"
echo "Амжилттай: $target ($(wc -c < "$target" | tr -d ' ') байт), $(wc -l < "$work/counts.tsv" | tr -d ' ') хүснэгт бүгд таарлаа. Түр сан устсан."
