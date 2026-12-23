#!/usr/bin/env bash
# Шифрлэгдсэн нөөц хуулбарыг ХООСОН ЛОКАЛ санд сэргээж, хүснэгт бүрийн мөрийн тоог тулгана.
#   ops/backup/restore.sh <itgel-....tar.age> <age хувийн түлхүүрийн файл> <postgresql://...@127.0.0.1:5432/хоосон_сан>
# Файлд хэрэглэгчийн бодит мэдээлэл байгаа. Дууссаны дараа локал санг устга.
set -euo pipefail
umask 077
export LC_ALL=C

fail() { echo "АЛДАА: $*" >&2; exit 1; }
[ $# -eq 3 ] || { sed -n '2,4p' "$0" >&2; exit 2; }
backup="$1" key="$2" url="$3"
[ -f "$backup" ] || fail "нөөц файл олдсонгүй: $backup"
[ -f "$key" ] || fail "түлхүүрийн файл олдсонгүй: $key"
for tool in age psql pg_restore tar; do command -v "$tool" > /dev/null || fail "$tool суугаагүй байна."; done

url_pattern='^postgres(ql)?://([^@/]*@)?(localhost|127\.0\.0\.1)(:[0-9]+)?/[^/?]+$'
[[ "$url" =~ $url_pattern ]] || fail "зөвхөн локал санд сэргээнэ (localhost, 127.0.0.1). Production-д зориулсан зааврыг 16-р тэмдэглэлээс үз."
sql() { psql -X -q -A -t -v ON_ERROR_STOP=1 "$url" "$@"; }

client="$(pg_restore --version | grep -oE '[0-9]+' | head -1)"
server="$(sql -c "SELECT current_setting('server_version_num')::int / 10000")" || fail "локал сантай холбогдож чадсангүй."
[ "$client" -ge 17 ] || fail "pg_restore $client байна. PostgreSQL 17 ба түүнээс дээш хэрэгтэй."
[ "$server" -ge 17 ] || fail "локал сервер PostgreSQL $server байна. 17 ба түүнээс дээш хэрэгтэй."
[ "$(sql -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'")" = 0 ] \
  || fail "сан хоосон биш байна. Шинэ хоосон сан үүсгэ — энэ скрипт юу ч дарж бичихгүй."

work="$(mktemp -d "${TMPDIR:-/tmp}/itgel-restore.XXXXXX")"
trap 'rm -rf "$work"' EXIT

echo "1/3 Шифрийг тайлж байна"
age --decrypt --identity "$key" --output "$work/backup.tar" "$backup" || fail "түлхүүр таарахгүй эсвэл файл гэмтсэн."
tar -C "$work" -xf "$work/backup.tar" database.dump counts.tsv
rm -f "$work/backup.tar"

echo "2/3 Сэргээж байна"
# Хоосон санд public схем аль хэдийн байгаа тул түүнийг үүсгэх мөрийг алгасна.
pg_restore --list "$work/database.dump" | grep -vE ' SCHEMA - public | COMMENT - SCHEMA public ' > "$work/toc"
pg_restore --use-list="$work/toc" --no-owner --no-privileges --single-transaction --exit-on-error --dbname="$url" "$work/database.dump"

echo "3/3 Мөрийн тоог тулгаж байна"
psql -X -q -A -t -v ON_ERROR_STOP=1 "$url" > "$work/restored.tsv" <<'SQL'
SELECT format('SELECT %L || E''\t'' || count(*) FROM public.%I', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C" \gexec
SQL
printf '%-34s %10s %10s\n' "Хүснэгт" "нөөцөд" "сэргэсэн"
join -t "$(printf '\t')" -a 1 -a 2 -e '-' -o 0,1.2,2.2 "$work/counts.tsv" "$work/restored.tsv" \
  | awk -F '\t' '{ printf "%-30s %10s %10s%s\n", $1, $2, $3, ($2 == $3 ? "" : "   ЗӨРҮҮ") }'
cmp -s "$work/counts.tsv" "$work/restored.tsv" || fail "мөрийн тоо зөрсөн."
echo "Амжилттай: $(wc -l < "$work/counts.tsv" | tr -d ' ') хүснэгт бүгд таарлаа."
