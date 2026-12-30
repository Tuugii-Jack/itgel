#!/usr/bin/env bash
set -euo pipefail
API=http://localhost:4000/api
PHONE=9$(printf "%07d" $((RANDOM*RANDOM%10000000)))
echo "тест дугаар: $PHONE"
j() { python3 -c "import sys,json;d=json.load(sys.stdin);print(json.dumps(eval(sys.argv[1]),ensure_ascii=False))" "$1"; }

echo "=== 1. categories (public) ==="
curl -s $API/categories | j "[ (c['name'],c['productCount']) for c in d['data'] ]"

echo "=== 2. products?type=ready ==="
curl -s "$API/products?type=ready" | j "[ (p['name'],p['price'],p['type'],p['arriveFrom'][:10]) for p in d['data'] ]"

echo "=== 3. products?type=order — costPrice алга байх ёстой ==="
curl -s "$API/products?type=order&pageSize=2" | j "[ ('costPrice' in p, p['name'], p['closeAt'][:10], p['arriveFrom'][:10], p['arriveTo'][:10]) for p in d['data'] ]"

PID=$(curl -s "$API/products?type=order" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print([p for p in d if p['status']=='ACTIVE' and p['sizes']][0]['id'])")
echo "=== 4. product detail $PID ==="
curl -s "$API/products/$PID" | j "(d['data']['name'],d['data']['sizes'],d['data']['colors'],len(d['data']['sizeChart']))"

echo "=== 5. auth otp (код зөвхөн SMS, API-д буцахгүй) ==="
OTP=$(curl -s -X POST $API/auth/otp -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"name\":\"Тест Хэрэглэгч\"}")
echo "$OTP" | j "(d['data']['phone'],d['data']['expiresInSec'],'devCode' in d['data'])"
echo "-- 60 сек дотор дахин илгээхийг хориглох:"
curl -s -X POST $API/auth/otp -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"name\":\"Тест Хэрэглэгч\"}" | j "(d.get('data') or {}).get('resendAfterSec') or d.get('error',{}).get('message')"
echo "-- буруу код:"
curl -s -X POST $API/auth/verify -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"code\":\"000000\"}" | j "d['error']['message']"

echo "=== 6a. хаагдсан бараа захиалах → 409 ==="
CLOSEDID=$(curl -s "$API/products?type=order" | python3 -c "import sys,json;d=json.load(sys.stdin)['data'];print([p for p in d if p['status']=='CLOSED'][0]['id'])")
curl -s -X POST $API/orders -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"items\":[{\"productId\":\"$CLOSEDID\",\"qty\":1}]}" | j "d['error']['message']"

echo "=== 6b. захиалга үүсгэх (хэмжээ сонгоогүй → алдаа) ==="
curl -s -X POST $API/orders -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"items\":[{\"productId\":\"$PID\",\"qty\":1}]}" | j "(d['error']['message'],d['error'].get('details'))"

echo "=== 7. захиалга үүсгэх (зөв) ==="
ORDER=$(curl -s -X POST $API/orders -H 'content-type: application/json' -d "{\"phone\":\"$PHONE\",\"name\":\"Тест\",\"items\":[{\"productId\":\"$PID\",\"qty\":2,\"size\":\"M\",\"color\":\"Хар\"}]}")
echo "$ORDER" | j "d['data']"
OCODE=$(echo "$ORDER" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['code'])")

echo "=== 8. хяналт /orders/$OCODE ==="
curl -s $API/orders/$OCODE | j "(d['data']['statusLabel'],d['data']['customer'],[ (s['key'],s['status'],(s['at'] or s['estimatedAt'] or '')[:10]) for s in d['data']['timeline'] ])"

echo "=== 10. store ==="
curl -s $API/store | j "(d['data']['storeName'],d['data']['workHours'],len(d['data']['deliveryFees']))"

echo "=== 11. админгүйгээр админ API — 401 ==="
curl -s $API/admin/orders | j "d['error']"

echo "=== 12. админ нэвтрэх (утас + OTP) ==="
docker exec itgel-db psql -U itgel -d itgel -c "UPDATE \"AdminUser\" SET phone='99000001', \"phoneVerifiedAt\"=NOW() WHERE email='admin@itgel.mn'" >/dev/null
docker exec itgel-db psql -U itgel -d itgel -c "INSERT INTO \"AdminLoginPhone\" (\"id\", \"adminUserId\", phone, \"verifiedAt\") SELECT concat('clp', replace(gen_random_uuid()::text, '-', '')), id, '99000001', NOW() FROM \"AdminUser\" WHERE email='admin@itgel.mn' AND NOT EXISTS (SELECT 1 FROM \"AdminLoginPhone\" p WHERE p.phone='99000001')" >/dev/null
curl -s -X POST $API/auth/otp -H 'content-type: application/json' -d '{"phone":"99000001"}' >/dev/null
CODE=$(docker exec itgel-db psql -U itgel -d itgel -At -c "SELECT code FROM \"PhoneOtp\" WHERE phone='99000001' AND purpose='LOGIN' AND \"usedAt\" IS NULL ORDER BY \"createdAt\" DESC LIMIT 1")
TOKEN=$(curl -s -D - -o /dev/null -X POST $API/auth/verify -H 'content-type: application/json' -d "{\"phone\":\"99000001\",\"code\":\"$CODE\"}" | sed -n 's/^[Ss]et-[Cc]ookie: itgel_a=\([^;]*\).*/\1/p')
AUTH="Authorization: Bearer $TOKEN"
echo "token ok: ${#TOKEN} тэмдэгт"

echo "=== 13. админ бараа — нэр, зарах үнэ ==="
curl -s -H "$AUTH" "$API/admin/products?pageSize=3" | j "[ (p['name'], p.get('currentRound') and p['currentRound'].get('sellPrice')) for p in d['data'] ]"

echo "=== 14. бараатай ангилал устгах → 409 ==="
CID=$(curl -s -H "$AUTH" $API/admin/categories | python3 -c "import sys,json;print([c for c in json.load(sys.stdin)['data'] if c['productCount']>0][0]['id'])")
curl -s -X DELETE -H "$AUTH" $API/admin/categories/$CID | j "d['error']"

echo "=== 15. буруу төлөв шилжилт → 409 ==="
OID=$(curl -s -H "$AUTH" "$API/admin/orders?status=NEW" | python3 -c "import sys,json;print(json.load(sys.stdin)['data'][0]['id'])")
curl -s -X PATCH -H "$AUTH" -H 'content-type: application/json' -d '{"status":"ARRIVED"}' $API/admin/orders/$OID/status | j "d['error']['message']"

echo "=== 15b. төлбөргүйгээр баталгаажуулах → 409 ==="
curl -s -X PATCH -H "$AUTH" -H 'content-type: application/json' -d '{"status":"CONFIRMED"}' $API/admin/orders/$OID/status | j "d['error']['message'][:50]"

echo "=== 15c. төлбөр бүртгэх ==="
DUE=$(curl -s -H "$AUTH" $API/admin/orders/$OID | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['dueAmount'])")
curl -s -X POST -H "$AUTH" -H 'content-type: application/json' -d "{\"amount\":$DUE,\"reference\":\"SMOKE\"}" $API/admin/orders/$OID/payments | j "(d['data']['totals']['paidAmount'],d['data']['totals']['dueAmount'])"

echo "=== 16. зөв шилжилт NEW → CONFIRMED ==="
curl -s -X PATCH -H "$AUTH" -H 'content-type: application/json' -d '{"status":"CONFIRMED"}' $API/admin/orders/$OID/status | j "(d['data']['code'],d['data']['statusLabel'],[ (s['key'],s['status']) for s in d['data']['timeline'] ][:3])"

echo "=== 17. ачаа: замд болгох, ирсэн болгох ==="
KEY="idempotency-key: smoke-$(date +%s)"
SHIP=$(curl -s -H "$AUTH" "$API/admin/cargo/days?stage=print" | python3 -c "import sys,json;print(','.join(g['id'] for d in json.load(sys.stdin)['data']['days'] for g in d['goods'])[:12000])")
ROWS=$(curl -s -H "$AUTH" "$API/admin/cargo/goods?stage=print&ids=$SHIP" | python3 -c "import sys,json;print(json.dumps({'rounds':[{'roundId':r['roundId'],'qty':r['qty'],'variants':[{'selections':v['selections'],'qty':v['qty']} for v in r['byVariant']]} for r in json.load(sys.stdin)['data']]}))")
curl -s -X POST -H "$AUTH" -H "$KEY-ship" -H 'content-type: application/json' -d "$ROWS" $API/admin/cargo/ship | j "(d['data']['goods'],d['data']['pieces'])"
LINES=$(curl -s -H "$AUTH" "$API/admin/cargo/goods?stage=transit&ids=$SHIP" | python3 -c "import sys,json;print(json.dumps({'lines':[{'roundId':g['roundId'],'selections':v['selections'],'seen':v['arrived'],'add':v['waiting'],'cargoFee':1000} for g in json.load(sys.stdin)['data'] for v in g['variants'] if v['waiting']>0]}))")
curl -s -X POST -H "$AUTH" -H "$KEY-receive" -H 'content-type: application/json' -d "$LINES" $API/admin/cargo/receive | j "(d['data']['goods'],d['data']['pieces'],d['data']['people'])"

echo "=== 18. ирсэн бараагаа аваагүй хүмүүс ==="
curl -s -H "$AUTH" $API/admin/cargo/people | j "[ (p['name'],p['pieces'],p['sms']) for p in d['data'] ]"

echo "=== 19. handover lookup + complete ==="
HCODE=$(curl -s -H "$AUTH" "$API/admin/orders?status=ARRIVED" | python3 -c "import sys,json;print(json.load(sys.stdin)['data'][0]['code'])")
curl -s -H "$AUTH" "$API/admin/handover/lookup?code=$HCODE" | j "(d['data']['code'],d['data']['canHandOver'],d['data']['dueAmount'],d['data']['blockReason'])"
HID=$(curl -s -H "$AUTH" "$API/admin/handover/lookup?code=$HCODE" | python3 -c "import sys,json;print(json.load(sys.stdin)['data']['id'])")
curl -s -X POST -H "$AUTH" -H 'content-type: application/json' -d '{}' $API/admin/handover/$HID/complete | j "(d['data']['code'],d['data']['statusLabel'],d['data']['paidAmount'],d['data']['dueAmount'])"

echo "=== 20. fulfilment сонголт (ARRIVED захиалга) ==="
ACODE=$(curl -s -H "$AUTH" "$API/admin/orders?status=ARRIVED" | python3 -c "
import sys,json
d=json.load(sys.stdin)['data']
free=[o['code'] for o in d if o['fulfilment'] is None]
print(free[0] if free else '')")
if [ -z "$ACODE" ]; then
  echo "  (авах арга сонгоогүй ARRIVED захиалга алга — алгаслаа)"
else
  curl -s -X POST -H 'content-type: application/json' -d "{\"type\":\"DELIVERY\",\"district\":\"Налайх\",\"khoroo\":\"3-р хороо\",\"address\":\"Тест гудамж 1\"}" $API/orders/$ACODE/fulfilment | j "d['data']"
fi

echo "=== 21. тайлан — борлуулалт, буцаалт ==="
curl -s -H "$AUTH" "$API/admin/reports/revenue?period=6m" | j "([ (s['month'],s['sold'],s['returned'],s['orders']) for s in d['data']['series'] ], d['data']['totals'])"

echo "=== 22. тайлан — бараагаар зарагдсан / буцаасан ==="
curl -s -H "$AUTH" "$API/admin/reports/products?limit=4" | j "[ (r['name'],r['soldQty'],r['soldAmount'],r['returnedQty'],r['returnedAmount']) for r in d['data'] ]"

echo "=== 23. хэрэглэгчид ==="
curl -s -H "$AUTH" "$API/admin/customers?pageSize=3" | j "[ (c['name'],c['phone'],c['orderCount'],c['totalSpent']) for c in d['data'] ]"

echo "=== 24. хүргэлтүүд ==="
curl -s -H "$AUTH" "$API/admin/deliveries" | j "[ (x['district'],x['status'],x['fee'],x['order']['code']) for x in d['data'] ]"

echo "=== 26. presigned upload URL ==="
APID=$(curl -s -H "$AUTH" "$API/admin/products?pageSize=1" | python3 -c "import sys,json;print(json.load(sys.stdin)['data'][0]['id'])")
curl -s -X POST -H "$AUTH" -H 'content-type: application/json' -d '{"contentType":"image/jpeg"}' $API/admin/products/$APID/images | j "(d['data']['method'],d['data']['key'],d['data']['expiresInSec'])"
echo "-- буруу төрөл:"
curl -s -X POST -H "$AUTH" -H 'content-type: application/json' -d '{"contentType":"application/pdf"}' $API/admin/products/$APID/images | j "d['error']['message']"

echo "=== 27. audit log ==="
curl -s -H "$AUTH" "$API/admin/settings/audit?limit=5" | j "[ (a['actor'],a['action'],a['entity']) for a in d['data'] ]"

echo "=== 28. валидаци — буруу утас ==="
curl -s -X POST $API/auth/otp -H 'content-type: application/json' -d '{"phone":"123"}' | j "(d['error']['code'],d['error']['details'])"

echo "=== БҮГД АМЖИЛТТАЙ ==="
