#!/usr/bin/env bash
# Production сангийн шифрлэгдсэн нөөц хуулбар. GitHub Actions (.github/workflows/backup.yml) ажиллуулна.
# Repo нийтэд нээлттэй: логт өгөгдөл, мөрийн тоо, сангийн хаяг ХЭЗЭЭ Ч бүү хэвлэ.
# Тайлал, тохируулга: docs/obsidian/Itgel/16 Нөөц хуулбар ба сэргээлт.md
set -euo pipefail
umask 077
export LC_ALL=C

fail() { echo "АЛДАА: $*" >&2; exit 1; }

for name in BACKUP_DATABASE_URL BACKUP_AGE_RECIPIENT BACKUP_R2_ENDPOINT BACKUP_R2_BUCKET AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY; do
  [ -n "${!name:-}" ] || fail "$name тохируулаагүй байна (GitHub Environment: backup)."
done

# --- Тохиргоог шалгах. Утгыг нь хэвлэхгүй. ---
case "$BACKUP_AGE_RECIPIENT" in
  AGE-SECRET-KEY-*) fail "BACKUP_AGE_RECIPIENT-д ХУВИЙН түлхүүр орсон байна. Нийтийн түлхүүр (age1...) тавина. Энэ түлхүүрийг сольж, шинийг үүсгэ." ;;
  age1*) ;;
  *) fail "BACKUP_AGE_RECIPIENT нь age1... гэж эхэлсэн нийтийн түлхүүр байх ёстой." ;;
esac
url_pattern='^postgres(ql)?://([^:@/]+):([^@/]+)@([^:/?]+)(:([0-9]+))?/([^?]+)'
[[ "$BACKUP_DATABASE_URL" =~ $url_pattern ]] || fail "BACKUP_DATABASE_URL буруу хэлбэртэй. Нууц үгийн тусгай тэмдэгтийг URL-encode хийнэ."
db_user="${BASH_REMATCH[2]}" db_password="${BASH_REMATCH[3]}" db_host="${BASH_REMATCH[4]}" db_port="${BASH_REMATCH[6]:-5432}"
if [ "${GITHUB_ACTIONS:-}" = true ]; then
  # GitHub нь secret-ийг зөвхөн бүтнээр нь нуудаг. Алдааны мэдээлэлд хэсэгчлэн гарахаас сэргийлнэ.
  for value in "$db_user" "$db_password" "$db_host" "${db_user#*.}" "${BACKUP_R2_ENDPOINT#https://}"; do echo "::add-mask::$value"; done
fi
[ "$db_port" != 6543 ] || fail "6543 нь transaction pooler, pg_dump ажиллахгүй. Session pooler (5432) ашиглана."
case "$db_host" in
  db.*.supabase.co) fail "Шууд холболт зөвхөн IPv6. GitHub runner IPv6-гүй тул Session pooler-ийн хаяг ашиглана." ;;
esac
export PGSSLMODE="${PGSSLMODE:-require}" PGCONNECT_TIMEOUT=30

work="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/itgel-backup.XXXXXX")"
trap 'rm -rf "$work"' EXIT

# --- Dump ба мөрийн тоог НЭГ агшнаас авна: psql snapshot-оо нээлттэй барьж байх хооронд pg_dump ажиллана. ---
export BACKUP_WORK="$work"
if ! psql -X -q -A -t -v ON_ERROR_STOP=1 -v counts="$work/counts.tsv" "$BACKUP_DATABASE_URL" > "$work/psql.out" 2> "$work/psql.err" <<'SQL'
-- RLS мөрийг чимээгүй нуухын оронд алдаа өгнө.
SET row_security = off;
BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY;
SELECT pg_export_snapshot() AS snapshot \gset
\setenv BACKUP_SNAPSHOT :snapshot
\! pg_dump --format=custom --schema=public --no-owner --no-privileges --snapshot="$BACKUP_SNAPSHOT" --file="$BACKUP_WORK/database.dump" "$BACKUP_DATABASE_URL" 2> "$BACKUP_WORK/dump.err"; echo $? > "$BACKUP_WORK/dump.rc"
\o :counts
SELECT format('SELECT %L || E''\t'' || count(*) FROM public.%I', tablename, tablename)
FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename COLLATE "C" \gexec
\o
COMMIT;
SQL
then
  # Бүтэн мөр нь сервер, хэрэглэгчийн нэр агуулдаг тул зөвхөн шалтгааныг хэвлэнэ.
  grep -oE '(password authentication failed|Tenant or user not found|could not translate host name|timeout expired|Connection refused|Network is unreachable|permission denied|row-level security|SSL|invalid URI)' "$work/psql.err" | sort -u | head -5 >&2 || true
  fail "Сантай холбогдох эсвэл унших үед алдаа гарлаа."
fi
if [ "$(cat "$work/dump.rc" 2>/dev/null)" != 0 ]; then
  grep -oE '(server version mismatch|permission denied for [a-z]+|row-level security|out of memory|No space left|authentication failed)' "$work/dump.err" | sort -u | head -5 >&2 || true
  fail "pg_dump амжилтгүй."
fi

# --- Шалгалт: файл бүтэн, гол хүснэгтүүд хоосон биш, dump дахь мөр бүр эх сантай тэнцүү. ---
[ -s "$work/database.dump" ] || fail "dump хоосон байна."
pg_restore --list "$work/database.dump" > "$work/toc" || fail "dump уншигдахгүй байна."
for table in Order Payment Customer; do
  grep -qE " TABLE DATA public $table " "$work/toc" || fail "dump-д $table хүснэгт алга."
  awk -F '\t' -v t="$table" '$1 == t && $2 > 0 { ok = 1 } END { exit !ok }' "$work/counts.tsv" || fail "$table хүснэгт хоосон байна."
done
pg_restore --data-only --file=- "$work/database.dump" | awk '
  !copying && /^COPY public\./ { name = $2; sub(/^public\./, "", name); gsub(/"/, "", name); rows = 0; copying = 1; next }
  copying && /^\\\.$/ { print name "\t" rows; copying = 0; next }
  copying { rows++ }
' | sort > "$work/dump-counts.tsv"
cmp -s "$work/counts.tsv" "$work/dump-counts.tsv" || fail "dump дахь мөрийн тоо эх сантай зөрж байна."

# --- Шифрлэх. Шифрлээгүй хуулбар энэ хавтаснаас гарахгүй. ---
name="itgel-$(date -u +%Y%m%dT%H%M%SZ).tar.age"
tar -C "$work" -cf - database.dump counts.tsv | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" --output "$work/$name"
[ "$(head -c 21 "$work/$name")" = "age-encryption.org/v1" ] || fail "шифрлэлт амжилтгүй."
rm -f "$work/database.dump"

# --- R2. Шинэ AWS CLI-ийн нэмэлт checksum-ийг зөвхөн шаардлагатай үед илгээнэ (S3-тай нийцтэй storage). ---
export AWS_DEFAULT_REGION=auto AWS_EC2_METADATA_DISABLED=true
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required AWS_RESPONSE_CHECKSUM_VALIDATION=when_required
r2() { aws --endpoint-url "$BACKUP_R2_ENDPOINT" s3api "$@"; }
r2 put-object --bucket "$BACKUP_R2_BUCKET" --key "daily/$name" --body "$work/$name" > /dev/null 2> "$work/r2.err" || {
  grep -oE '\((AccessDenied|NoSuchBucket|InvalidAccessKeyId|SignatureDoesNotMatch|[A-Za-z]+)\)' "$work/r2.err" | head -1 >&2 || true
  fail "R2 руу илгээж чадсангүй."
}
size="$(wc -c < "$work/$name" | tr -d ' ')"
stored="$(r2 head-object --bucket "$BACKUP_R2_BUCKET" --key "daily/$name" --query ContentLength --output text 2>/dev/null || true)"
[ "$stored" = "$size" ] || fail "R2 дахь файлын хэмжээ зөрж байна."

echo "Нөөц хуулбар амжилттай: daily/$name ($(wc -l < "$work/counts.tsv" | tr -d ' ') хүснэгт, мөр бүр тулгагдсан)."
