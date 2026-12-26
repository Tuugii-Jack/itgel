#!/usr/bin/env bash
# Production-оос УНШИХ нэг асуулга: ops/backup/read.sh -c "SHOW timezone"   эсвэл   -f backend/scripts/launch-counts.sql
# Бичих команд алдаа өгнө. PGOPTIONS-ийг Supabase-ийн pooler үл тоодог тул холбогдсоны дараа SET хийнэ.
# Өөр тохиргооны файл: ENV_FILE=…
set -euo pipefail
here="$(cd "$(dirname "$0")/../.." && pwd)"
env_file="${ENV_FILE:-$here/backend/.env.production.local}"
. "$here/ops/backup/connect.sh"
exec psql -X -q -v ON_ERROR_STOP=1 -c "SET default_transaction_read_only = on" "$@"
