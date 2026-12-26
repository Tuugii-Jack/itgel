#!/bin/sh
# Нээлтийн дараах шалгалт. Зөвхөн уншина, нэвтрэхгүй, захиалга үүсгэхгүй.
#   backend/scripts/check-live.sh                  бүгд нээлттэй
#   LOCKED=1 backend/scripts/check-live.sh         дэлгүүр түгжээтэй, админ нээлттэй үе
#   AUTH=verify|code …                             нэвтрэх горим заавал ийм байна
#   ✓ зөв   ✗ алдаа   ◦ хөтчөөр эсвэл өөр сүлжээнээс шалгана, алдаа биш
# Локал дээр турших: SHOP=http://localhost:3100 API=http://localhost:4001 ADMIN= WAF= backend/scripts/check-live.sh
SHOP=${SHOP-https://itgelshop.mn} API=${API-https://api.itgelshop.mn} ADMIN=${ADMIN-https://admin.itgelshop.mn} WAF=${WAF-1} LOCKED=${LOCKED-} AUTH=${AUTH-}
bad=0 look=0 work=$(mktemp -d) || exit 1
trap 'rm -rf "$work"' EXIT

# Хариуг нэг удаа авна: code — төлөв, header <нэр>, has <бичвэр>, mitigated — Vercel-ийн хамгаалалт зогсоосон бол deny, challenge.
get() { code=$(curl -s -m 20 -o "$work/body" -D "$work/head" -w '%{http_code}' -H "Origin: $SHOP" "$@"); mitigated=$(header x-vercel-mitigated); }
header() { tr -d '\r' < "$work/head" | awk -v name="$1" 'BEGIN { FS = ":" } tolower($1) == name { sub(/^[^:]*: */, ""); value = $0 } END { print value }'; }
has() { grep -q -- "$1" "$work/body" && echo тийм || echo үгүй; }
ok() { echo "✓ $1"; }
no() { bad=$((bad + 1)); echo "✗ $1"; }
later() { look=$((look + 1)); echo "◦ $1"; }
say() {
  if [ "$2" = "$3" ]; then ok "$1"
  elif [ "$mitigated" = deny ]; then no "$1: 403 deny. «Launch block» эсвэл өөр WAF дүрэм хааж байна"
  elif [ -n "$mitigated" ]; then later "$1: хамгаалалт ажиллаж байна ($mitigated), хөтчөөр шалга"
  else no "$1: «$3» гарах ёстой, «$2» гарлаа"; fi
}
# API-д ямар ч хамгаалалт зогсоох ёсгүй: QPay-ийн callback мөн хаагдана.
api() { if [ -n "$mitigated" ]; then no "$1: API-г Vercel-ийн дүрэм хааж байна ($mitigated)"; else say "$@"; fi; }

get "$API/health"; api "API ажиллаж байна" "$(has '"ok":true')" тийм
get "$API/api/auth/methods"
mode=$(sed -n 's/.*"customer":"\([a-z]*\)".*/\1/p' "$work/body")
api "API шинэ код, нэвтрэх горим: ${mode:-алга}" "${mode:-алга}" "${AUTH:-${mode:-verify эсвэл code}}"
if [ "$AUTH" = verify ] && [ "$mode" = verify ]; then api "Мессеж илгээж чадахгүй хүнд нөөц код нээлттэй" "$(has '"codeFallback":true')" тийм; fi
get "$API/api/store"; api "API дэлгүүрийн хаягийг зөвшөөрнө" "$(header access-control-allow-origin)" "$SHOP"
api "QPay бэлэн" "$(has '"qpay":{"enabled":true,"ready":true')" "${QPAY-тийм}"
get "$API/api/admin/orders"; api "Нэвтрээгүй хүнд админ хаалттай" "$code" 401

get "$SHOP/"
if [ -n "$LOCKED" ] && [ "$mitigated" = deny ]; then ok "Дэлгүүр түгжээтэй (403)"
else
  [ -z "$LOCKED" ] || later "Дэлгүүр энэ сүлжээнээс нээлттэй: танай IP зөвшөөрөгдсөн бол зөв. Утасны датагаар 403 гарахыг шалга"
  say "Дэлгүүр /" "$code" 200
  say "Дэлгүүр шинэ код (CSP)" "$(header content-security-policy | grep -c "default-src 'self'")" 1
  for path in /order /cart /robots.txt /sitemap.xml; do get "$SHOP$path"; say "Дэлгүүр $path" "$code" 200; done
  get "$SHOP/p/bhgui"; say "Байхгүй хуудас" "$code" 404
fi
if [ -n "$ADMIN" ]; then
  get "$ADMIN/workspace/login"; say "Админы нэвтрэх хуудас бүгдэд нээлттэй" "$code" 200
fi
if [ -n "$WAF" ]; then
  get -A 'Go-http-client/2.0' "$SHOP/"; mitigated=; say "WAF: бот хаалттай" "$code" 403
  get "$SHOP/shop/"; mitigated=; say "WAF: хуучин зам хаалттай" "$code" 403
fi
[ $look = 0 ] || echo "◦ $look зүйлийг хөтчөөр шалгана: тэмдэглэл 10, «Хөтчөөр шалгах»."
[ $bad = 0 ] && echo "Алдаа алга." || { echo "$bad шалгалт унасан."; exit 1; }
