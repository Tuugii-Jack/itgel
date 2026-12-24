#!/bin/sh
# Нээлтийн дараах шалгалт. Зөвхөн уншина, нэвтрэхгүй, захиалга үүсгэхгүй.
#   ✓ зөв   ✗ алдаа   ◦ Vercel-ийн хамгаалалт curl-ыг зогсоосон: алдаа биш, хөтчөөр шалгана
# Локал дээр турших: SHOP=http://localhost:3100 API=http://localhost:4001 ADMIN= WAF= scripts/check-live.sh
SHOP=${SHOP-https://itgelshop.mn} API=${API-https://api.itgelshop.mn} ADMIN=${ADMIN-https://admin.itgelshop.mn} WAF=${WAF-1}
bad=0 guarded=0 work=$(mktemp -d) || exit 1
trap 'rm -rf "$work"' EXIT

# Хариуг нэг удаа авна: code — төлөв, header <нэр>, has <бичвэр>, mitigated — хамгаалалт зогсоосон бол шалтгаан.
get() { code=$(curl -s -m 20 -o "$work/body" -D "$work/head" -w '%{http_code}' -H "Origin: $SHOP" "$@"); mitigated=$(header x-vercel-mitigated); }
header() { tr -d '\r' < "$work/head" | awk -F': ' -v name="$1" 'tolower($1) == name { sub(/^[^:]*: */, ""); value = $0 } END { print value }'; }
has() { grep -q -- "$1" "$work/body" && echo тийм || echo үгүй; }
say() {
  if [ "$2" = "$3" ]; then echo "✓ $1"
  elif [ -n "$mitigated" ]; then guarded=$((guarded + 1)); echo "◦ $1: хамгаалалт ажиллаж байна ($mitigated), хөтчөөр шалга"
  else bad=$((bad + 1)); echo "✗ $1: «$3» гарах ёстой, «$2» гарлаа"; fi
}
# API-д хамгаалалт зогсоох ёсгүй: зогсоосон бол түгжээ (Launch block) авагдаагүй, эсвэл QPay-ийн callback ч хаагдана.
api() { [ -z "$mitigated" ] || { bad=$((bad + 1)); echo "✗ $1: API-г Vercel-ийн дүрэм хааж байна ($mitigated)"; return; }; say "$@"; }

get "$API/health"; api "API ажиллаж байна" "$(has '"ok":true')" тийм
get "$API/api/auth/methods"; api "API шинэ код, нэвтрэх код SMS-ээр" "$(has '"customer":"code"')" тийм
get "$API/api/store"; api "API дэлгүүрийн хаягийг зөвшөөрнө" "$(header access-control-allow-origin)" "$SHOP"
api "QPay бэлэн" "$(has '"qpay":{"enabled":true,"ready":true')" "${QPAY-тийм}"
get "$API/api/admin/orders"; api "Нэвтрээгүй хүнд админ хаалттай" "$code" 401

get "$SHOP/"; say "Дэлгүүр /" "$code" 200
say "Дэлгүүр шинэ код (CSP)" "$(header content-security-policy | grep -c "default-src 'self'")" 1
for path in /order /cart /robots.txt /sitemap.xml; do get "$SHOP$path"; say "Дэлгүүр $path" "$code" 200; done
get "$SHOP/p/bhgui"; say "Байхгүй хуудас" "$code" 404
[ -z "$ADMIN" ] || { get -L "$ADMIN/"; say "Админы хаяг удирдлага руу" "$(curl -s -L -o /dev/null -m 20 -w '%{url_effective}' "$ADMIN/" | grep -c /workspace)" 1; }
if [ -n "$WAF" ]; then
  get -A 'Go-http-client/2.0' "$SHOP/"; mitigated=; say "WAF: бот хаалттай" "$code" 403
  get "$SHOP/shop/"; mitigated=; say "WAF: хуучин зам хаалттай" "$code" 403
fi
[ $guarded = 0 ] || echo "$guarded шалгалтыг хөтчөөр хийнэ: тэмдэглэл 10, «Хөтчөөр шалгах»."
[ $bad = 0 ] && echo "Алдаа алга." || { echo "$bad шалгалт унасан."; exit 1; }
