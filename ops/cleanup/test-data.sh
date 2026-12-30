#!/usr/bin/env bash
# Туршилтын өгөгдлийг цэвэрлэх. ЗӨВХӨН эзэн зөвшөөрсний дараа, сайт түгжээтэй үед.
#   ops/cleanup/test-data.sh           бүгдийг хийж үзээд буцаана: тоо гарна, юу ч өөрчлөгдөхгүй
#   ops/cleanup/test-data.sh --apply   жинхэнээр. Сүүлийн 30 минутад авсан нөөцгүй бол ажиллахгүй
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
env_file="${ENV_FILE:-$here/backend/.env.production.local}"
apply=no
case "${1:-}" in "") ;; --apply) apply=DELETE ;; *) echo "Танихгүй сонголт: $1" >&2; exit 2 ;; esac
. "$here/ops/backup/connect.sh"
if [ "$apply" = DELETE ]; then
  fresh="$(find "${BACKUP_DIR:-$HOME/itgel-backups}" -name 'itgel-prod-*.dump' -mmin -30 -size +10k 2> /dev/null | head -1)"
  [ -n "$fresh" ] || fail "сүүлийн 30 минутын нөөц алга. Эхлээд ops/backup/manual.sh ажиллуулна."
  read -r -p "Захиалга, хэрэглэгч, төлбөр бүгд устана, буцаах нь зөвхөн нөөцөөс. Үргэлжлүүлэх бол «УСТГА» гэж бичнэ: " answer
  [ "$answer" = "УСТГА" ] || fail "болиулсан, юу ч өөрчлөөгүй."
fi
exec psql -X -q -v ON_ERROR_STOP=1 -v apply="$apply" -f "$here/ops/cleanup/test-data.sql"
