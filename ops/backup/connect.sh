#!/usr/bin/env bash
# Production сантай ЗӨВХӨН УНШИХ холболт. Дангаараа ажиллахгүй: manual.sh, read.sh дуудна.
# Нууц үгийг PG* хувьсагчаар өгдөг: процессын жагсаалтад харагдахгүй, «?»-ийн ард байгаа Prisma-ийн параметр psql-д очихгүй.
set -euo pipefail
umask 077
export LC_ALL=C

fail() { echo "АЛДАА: $*" >&2; exit 1; }
[ -f "$env_file" ] || fail "тохиргооны файл олдсонгүй: $env_file"
for dir in /opt/homebrew/opt/postgresql@17/bin /usr/local/opt/postgresql@17/bin; do [ -d "$dir" ] && PATH="$dir:$PATH"; done
need() { for tool; do command -v "$tool" > /dev/null || fail "$tool суугаагүй. brew install postgresql@17"; done; }
need psql node

# node --env-file нь терминалд байгаа хувьсагчийг дардаггүй: өөр сан нөөцлөхөөс сэргийлж эхлээд арилгана.
connection="$(env -u DIRECT_URL node --env-file="$env_file" -e '
  const quote = (value) => "\x27" + value.replaceAll("\x27", "\x27\\\x27\x27") + "\x27";
  let url; try { url = new URL(process.env.DIRECT_URL); } catch { process.exit(1); }
  const part = { PGHOST: url.hostname, PGPORT: url.port || "5432", PGUSER: decodeURIComponent(url.username), PGPASSWORD: decodeURIComponent(url.password), PGDATABASE: url.pathname.slice(1) || "postgres" };
  for (const [name, value] of Object.entries(part)) console.log("export " + name + "=" + quote(value));
' 2> /dev/null)" || fail "DIRECT_URL уншигдсангүй."
eval "$connection"; unset connection
[ "$PGPORT" != 6543 ] || fail "6543 нь transaction pooler, pg_dump ажиллахгүй. Session pooler (5432)-ийн хаяг хэрэгтэй."
case "$PGHOST" in db.*.supabase.co) echo "Анхаар: шууд хаяг зөвхөн IPv6. Холбогдохгүй бол Session pooler-ийн хаяг ашиглана." ;; esac
export PGSSLMODE="${PGSSLMODE:-require}" PGCONNECT_TIMEOUT=30
echo "Уншиж байгаа сан: $(printf %s "$PGHOST" | sed -E 's/^db\.[a-z0-9]+\./db.<ref>./'), порт $PGPORT"
