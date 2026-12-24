#!/bin/sh
# Нээлтийн дараах шалгалт. Зөвхөн уншина, нэвтрэхгүй, захиалга үүсгэхгүй.
# Локал дээр турших: SHOP=http://localhost:3100 API=http://localhost:4001 ADMIN= WAF= scripts/check-live.sh
SHOP=${SHOP-https://itgelshop.mn} API=${API-https://api.itgelshop.mn} ADMIN=${ADMIN-https://admin.itgelshop.mn} WAF=${WAF-1}
bad=0
say() { [ "$2" = "$3" ] && echo "✓ $1" || { bad=$((bad + 1)); echo "✗ $1: «$3» гарах ёстой, «$2» гарлаа"; }; }
code() { curl -s -o /dev/null -m 20 -w '%{http_code}' "$@"; }
has() { curl -s -m 20 "$1" | grep -q -- "$2" && echo тийм || echo үгүй; }
header() { curl -s -m 20 -D - -o /dev/null -H "Origin: $SHOP" "$1" | tr -d '\r' | grep -i "^$2:" | head -1 | cut -d' ' -f2-; }

say "API ажиллаж байна" "$(has "$API/health" '"ok":true')" тийм
say "API шинэ код, нэвтрэх код SMS-ээр" "$(has "$API/api/auth/methods" '"customer":"code"')" тийм
say "API дэлгүүрийн хаягийг зөвшөөрнө" "$(header "$API/api/store" access-control-allow-origin)" "$SHOP"
say "QPay бэлэн" "$(has "$API/api/store" '"qpay":{"enabled":true,"ready":true')" "${QPAY-тийм}"
say "Нэвтрээгүй хүнд админ хаалттай" "$(code "$API/api/admin/orders")" 401
for path in / /order /cart /robots.txt /sitemap.xml; do say "Дэлгүүр $path" "$(code "$SHOP$path")" 200; done
say "Дэлгүүр шинэ код (CSP)" "$(header "$SHOP/" content-security-policy | grep -c "default-src 'self'")" 1
say "Байхгүй хуудас" "$(code "$SHOP/p/bhgui")" 404
[ -z "$ADMIN" ] || say "Админы хаяг удирдлага руу" "$(curl -s -L -o /dev/null -m 20 -w '%{url_effective}' "$ADMIN/" | grep -c /workspace)" 1
if [ -n "$WAF" ]; then
  say "WAF: бот хаалттай" "$(code -A 'Go-http-client/2.0' "$SHOP/")" 403
  say "WAF: хуучин зам хаалттай" "$(code "$SHOP/shop/")" 403
fi
[ $bad = 0 ] && echo "Бүгд зөв." || { echo "$bad шалгалт унасан."; exit 1; }
