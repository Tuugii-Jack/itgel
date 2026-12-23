# itgel — backend

Захиалгын дэлгүүрийн API. Node.js + TypeScript + Express + PostgreSQL (Prisma).
Заавар: [`backend-prompt.md`](backend-prompt.md). API лавлах: [`openapi.yaml`](openapi.yaml).

## 2026-09-16 засварыг байрлуулах

Шинэ backend-ийг эхлүүлэхээс өмнө `npx prisma migrate deploy` ажиллуулна
(`DIRECT_URL` нь pooler биш, шууд 5432).

Энэ удаад нэмэгдсэн гол migration:
`20260916120000_checkout_idempotency` — checkout давхар даралтад `CheckoutIdempotency`
хүснэгт. Мөн утасны OTP баталгаа, лизингийн SMS загвар, бэлэн барааны эзэн/өрний хаалт
(`20260912*`–`20260915*`) орно.

Vercel дээр frontend `NEXT_PUBLIC_API_URL=https://api.itgelshop.mn/api` байх ёстой.
Лизингийн QPay-г асаахдаа дэлгүүрийн `QPAY_*`-г бүү хуул — `LEASING_QPAY_ENABLED=true`
болон `LEASING_QPAY_CLIENT_ID` / `CLIENT_SECRET` / `INVOICE_CODE` /
`CALLBACK_URL=https://api.itgelshop.mn/api/orders/leasing-qpay/callback` тусдаа тавина.

Шалгалт: backend дээр `npm test` болон `npm run typecheck`; frontend дээр
`node --test tests/*.test.mjs` (Node 22.18+) болон `npx tsc --noEmit --incremental false`.

## Эхлүүлэх

```bash
# .env git-д байхгүй. Локал/production утгыг өөрөө тавина.
npm install
npx prisma migrate deploy     # хүснэгтүүд үүсгэнэ
npm run seed                  # жишиг өгөгдөл
npm run dev                   # http://localhost:4000
```

Өгөгдлийн сан нь **Supabase Postgres** (pooler). Локал дээр ажиллуулах бол
`docker compose up -d` гээд `.env`-ийн локал холболтын мөрүүдийг идэвхжүүлнэ.

Админ: `admin@itgel.mn` / `admin123` (`.env`-ээс солино).

| Команд | Үйлдэл |
| --- | --- |
| `npm run dev` | Хөгжүүлэлтийн сервер (watch) |
| `npm run build` / `npm start` | Production build ба ажиллуулах |
| `npm test` | Бизнес логик, HTTP, зэрэгцээ үйлдлийн тест — isolated env шаарддаг |
| `npm run test:isolated` | `ITGEL_TEST_DATABASE_URL`-д заасан тусдаа локал санд бүх тест; QPay/SMS/storage mock |
| `npm run test:e2e` | Бүтэн урсгалын тест — сервер ажиллаж байх шаардлагатай |
| `npm run typecheck` | TypeScript шалгалт |
| `npm run seed` | Өгөгдлийг **бүхэлд нь устгаад** шинээр үүсгэнэ. Зөвхөн локал сан дээр ажиллана |
| `npm run backfill:payments` | Хуучин захиалгуудыг төлбөрийн дэвтэрт буулгана |

## Бүтэц

```
prisma/schema.prisma    Өгөгдлийн сангийн загвар
prisma/seed.ts          6 ангилал, 10 бараа, 7 хэрэглэгч, 3 багц, 9 захиалга, 6 сарын түүх
src/lib/                Цэвэр бизнес логик — огноо, мөнгө, төлөв шилжилт, код үүсгэлт
src/services/           Prisma-тай ажилладаг давхарга — захиалга, хүргэлт, SMS, storage
src/routes/public/      /api — хэрэглэгчийн endpoint-ууд
src/routes/admin/       /api/admin — JWT + ADMIN/STAFF
src/cron/               Автомат ажлууд
tests/                  Vitest — огноо бодох, төлөв шилжих, төлбөр
```

`src/lib` нь өгөгдлийн сангаас хамааралгүй тул тест шууд ажиллана.

## Гол дүрмүүд

**Огноо.** Бүх бодолт `Asia/Ulaanbaatar` (UTC+8).
`closeAt = null` бол бэлэн бараа — маргааш авна. Урьдчилсан захиалгын ирэх огноо
багцын ETA-аар тодорхойлогдоно.

**Мөнгө.** Бүх дүн бүхэл тоо (₮), float хэрэглэхгүй. Тайлангийн ашиг зөвхөн `HANDED_OVER`
захиалгаас, `costPriceSnapshot`-оор бодогдоно. Цуцлагдсан мөр борлуулалт, ашгийн аль алинд
ордоггүй.

**Төлбөрийн дэвтэр.** Мөнгөний цорын ганц эх сурвалж нь `Payment` хүснэгт. Захиалга дээрх
`subtotal / paidAmount / refundedAmount / dueAmount` багана нь зөвхөн хайлтад зориулсан кэш
бөгөөд [`recalcOrderTotals()`](src/services/money.ts) -ээр л шинэчлэгдэнэ.

- **Төлбөр үргэлж 100%** — урьдчилгааны хувь гэсэн ойлголт байхгүй. Захиалга өгөхөд
  барааны дүнг бүтнээр шилжүүлнэ.
- Захиалга үүсэхэд **мөнгө орсонд тооцогдохгүй** — `dueAmount` нь бүтэн дүн хэвээр.
- Админ шилжүүлгийг шалгаад `POST /admin/orders/:id/payments` -ээр бүртгэнэ.
- Бараа бүрэн төлөгдөөгүй бол захиалга `CONFIRMED` болохгүй (**409**). Бэлнээр авсан бол
  `force: true` -ээр давна.
- Буцаалт нь эсрэг мөр — бичилт хэзээ ч устдаггүй. Цэвэр орлогоос хэтэрвэл 409.
- Хүлээлгэн өгөх, хүргэлт дуусахад авсан мөнгө мөн дэвтэрт бичигдэнэ.

`dueAmount = subtotal + deliveryFee − (paidAmount − refundedAmount)`. Сөрөг бол илүү төлсөн —
буцаах шаардлагатай гэсэн үг. Хүргэлтийн хураамж нь бараа ирсний дараа нэмэгддэг тул
баталгаажуулах болзолд ордоггүй (`fullyPaid()` нь зөвхөн `subtotal`-ыг шалгана).

**Өртөг нууц.** `costPrice` хэрэглэгчийн API-д хэзээ ч гарахгүй — `publicProduct()` ба
`adminProduct()` тусдаа serializer.

**Төлөв.** `NEW → CONFIRMED → IN_BATCH → IN_TRANSIT → ARRIVED → HANDED_OVER`, нэг алхмаар.
`CANCELLED` руу `HANDED_OVER`-с бусад бүх төлвөөс. Буруу шилжилтэд **409**.
Багцын шат ахихад дотор байгаа захиалгууд алхам алхмаар дагаж шилжинэ
(`IN_TRANSIT` → захиалга `IN_TRANSIT`, `AT_WAREHOUSE` → `ARRIVED`).

**Устгалт.** Бүх устгалт soft delete (`deletedAt`) — захиалгын түүх алдагдахгүй.
Бараатай ангилал устгагдахгүй (409). Захиалгын мөрийг тусад нь цуцалж болно
(`cancelledAt`) — бэлэн барааны үлдэгдэл буцаж нэмэгдэнэ, бүх мөр цуцлагдвал
захиалга өөрөө `CANCELLED` болно.

**Багц.** Шат ахиулах нь **нэг транзакц** — багц ба доторх бүх захиалга хамт шилжинэ,
дунд нь алдвал юу ч өөрчлөгдөхгүй. Дахин дуудахад аюулгүй: аль хэдийн зорилтод хүрсэн
захиалгыг алгасна ([`advanceBatch()`](src/services/batches.ts)).

**Хүргэлтийн сул зай.** Өдөр тус бүрээр advisory lock авч шалгадаг тул хоёр хэрэглэгч
сүүлийн зайг зэрэг авах боломжгүй.

**Rate limit.** `/api` нийтдээ нэг IP-д минутад 300 хүсэлт (429 + `Retry-After`); QPay-ийн хоёр
callback, `/api/cron`, `/health` хамаарахгүй. Дээр нь OTP дугаар тус бүрээр (60 сек, цагт 5),
захиалга үүсгэх IP-ээр (10 мин / 10).
Тоолуур санах ойд, **instance бүрд тусдаа** — N instance зэрэг ажиллавал бодит хязгаар N дахин
хүртэл сул болно. Limiter бүр 10,000-аас олон түлхүүр хадгалахгүй, хамгийн хуучныг хасна.
Нэгдсэн тоолуур хэрэгтэй бол Redis рүү шилжүүлнэ — интерфейс нь адил.

## Автомат ажлууд (cron, UB цагаар)

Production-д `backend/vercel.json`-ы cron ажиллана (`Authorization: Bearer CRON_SECRET`). Үнэгүй багцад бүртгэл
бүр өдөрт нэг удаа, төсөлд 100 хүртэл байж болно; тиймээс цаг тутмын ажлыг 24 бүртгэлээр хийсэн.

| Хугацаа (UB) | Зам | Ажил |
| --- | --- | --- |
| Цаг тутам | `/api/cron/unpaid-cancel` | Хугацаа дууссан тойрог хаах, төлөөгүй захиалга цуцлах, нээлттэй QR хаах |
| 04:00–04:59 | `/api/cron/daily` | Агуулахын хураамж, хуучирсан захиалгын тайлан, устгасан захиалгын цэвэрлэгээ |
| 08:00–08:59 | `/api/cron/sms-delivery` | CallPro SMS хүргэлтийн төлөв. SMS дахин илгээхгүй. Админ `POST /api/admin/settings/sms-delivery-check` мөн зөвхөн GET шалгана |

Локал процесст ижил ажлыг `node-cron` (`src/cron/index.ts` `startCron`) хийнэ. Цэвэрлэгээ анхдагчаар юу ч
устгахгүй, зөвхөн тоолно; `PURGE_DELETED_ORDERS=delete` тавьсан үед л устгана.

Бараа ирсэн SMS автоматаар явахгүй — админ ачааны багцыг «Агуулахад» болгосны дараа товчоор илгээнэ.
Локал хуваарийг `CRON_ENABLED=false` болгож унтраана.

## Гадаад үйлчилгээ

**SMS** — хоёр CallPro бүртгэл (`src/services/sms.ts`).

Лизинг админ (сануулга, чөлөөт SMS):

```bash
SMS_PROVIDER=callpro
SMS_API_KEY=           # лизингийн CallPro API key
SMS_FROM=              # лизингийн special number, ж: 72xxxxxx
```

Дэлгүүрийн OTP + шоп админ (бараа ирсэн). Тусдаа API key — лизингийнхээ бүү хуул:

```bash
SHOP_SMS_PROVIDER=callpro   # local: console гэж тодорхой заана
SHOP_SMS_API_URL=https://api-text.callpro.mn/v1/sms
SHOP_SMS_API_KEY=
SHOP_SMS_FROM=              # шопын special number, ж: 72723038
```

Нэвтрэх код, «бараа ирлээ»-г тусад нь verify.mn-ээр явуулж болно. Өгөөгүй бол `SHOP_SMS_PROVIDER` хэвээр:

```bash
SHOP_OTP_SMS_PROVIDER=       # callpro | verify | console
SHOP_ARRIVAL_SMS_PROVIDER=   # callpro | verify | console
VERIFY_API_KEY=              # verify сонгосон үед заавал
PHONE_AUTH_MODE=             # code (анхдагч) | verify — хэрэглэгч мессеж илгээж нэвтэрнэ
PHONE_CODE_FALLBACK=         # off (анхдагч) | on — verify үед кодоор нэвтрэх нөөц
```

Түлхүүр орсон суваг `POST https://api-text.callpro.mn/v1/sms/send` (`x-api-key`, JSON `{from,to,text}`) ашиглана. `SHOP_SMS_API_URL` аль хэдийн `/send`-ээр төгссөн бол давхар нэмэхгүй.
`/send` 200 + `message_id` + `status: queued` нь хүлээн авсан гэсэн үг, утсанд хүрсэн гэсэн үг биш. Хүргэлтийг `GET /v1/sms/:message_id`-ийн `delivered` болон `messages[].events` (QUEUED / DELIVERED / UNDELIVERED) дээр cron/админ шалгана — HTTP хүсэлт дотор хүлээхгүй. CHANGED, RATE, `delivered:false`, 401/404/5xx/timeout-ийг failed гэж үзэхгүй.
CallPro тохиргоо дутуу бол алдаа буцаана, console руу автоматаар шилжихгүй. Console зөвхөн `SMS_PROVIDER=console` / `SHOP_SMS_PROVIDER=console` үед, production дээр жинхэнэ илгээлт мэт амжилт буцаахгүй.

Vercel Cron: `GET /api/cron/sms-delivery` (`backend/vercel.json`). Hobby дээр өдөрт нэг (`0 0 * * *`). Шалгах цонх 48 цаг; админ «Хүргэлт шалгах» товч мөн зөвхөн delivery GET ажиллуулна. CallPro webhook schema батлагдаагүй тул webhook ашиглаагүй.

**Зураг** — presigned PUT URL. `POST /api/admin/products/:id/images` → `uploadUrl` руу файлаа
шууд PUT хийж, дараа нь `PATCH /api/admin/products/:id/images` -ээр `publicUrl`-уудыг бүртгэнэ.
`STORAGE_PROVIDER` нь `auto` (R2 → Supabase → mock), `r2`, `supabase`, `mock`.
Хариултын `provider` талбар аль нь ажилласныг заана.

### Cloudflare R2

R2 бол S3-нийцтэй тул S3 замаар ажиллана. `.env`-д:

```bash
R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
R2_REGION=auto                 # R2 дээр заавал "auto"
R2_BUCKET=itgel-test
R2_ACCESS_KEY_ID=              # R2 → Manage API tokens (32 тэмдэгт)
R2_SECRET_ACCESS_KEY=
R2_PUBLIC_BASE_URL=https://pub-<hash>.r2.dev
R2_FORCE_PATH_STYLE=true
```

Түлхүүр орсны дараа `STORAGE_PROVIDER=auto` үед R2 автоматаар сонгогдоно.

### R2 CORS (заавал)

Админ панелиас зураг байршуулахад браузер R2 руу **шууд** PUT хийдэг тул bucket дээр
CORS тохируулаагүй бол preflight `OPTIONS` 403 буцаж, байршуулалт ажиллахгүй.

Гурван зам байна — аль нэгийг нь сонгоно.

**1. Wrangler (Cloudflare-ийн өөрийн CLI).** Нэг удаа нэвтэрсний дараа хамгийн хялбар:

```bash
npx wrangler login          # хөтөч нээгдэж зөвшөөрөл асууна (нэг удаа)
npm run r2:cors             # r2-cors.json-г bucket дээр тавина
npm run r2:cors:list        # шалгах
```

Домэйн нэмэхдээ [`r2-cors.json`](r2-cors.json)-ы `allowed.origins` дотор бичнэ.
`wrangler login`-ы оронд `CLOUDFLARE_API_TOKEN` (Workers R2 Storage: Edit эрхтэй)
орчны хувьсагч ашиглаж болно.

**2. S3-нийцтэй API.** `.env`-ийн R2 түлхүүрээр:

```bash
npx tsx scripts/r2-cors.ts                     # .env-ийн CORS_ORIGIN + localhost
npx tsx scripts/r2-cors.ts https://itgel.mn    # production домэйн нэмэх
npx tsx scripts/r2-cors.ts --show              # одоогийн тохиргоог харах
```

Энэ зам **Admin Read & Write** түвшний R2 токен шаардана. Байршуулалтад хэрэглэдэг
*Object Read & Write* токен bucket-ийн тохиргоо өөрчлөх эрхгүй тул `AccessDenied` буцаана.

**3. Dashboard.** R2 → bucket → **Settings → CORS Policy** дотор (энэ нь S3 хэлбэрийн JSON):

```json
[{ "AllowedOrigins": ["http://localhost:3000"],
   "AllowedMethods": ["PUT", "GET", "HEAD"],
   "AllowedHeaders": ["content-type"],
   "ExposeHeaders": ["ETag"],
   "MaxAgeSeconds": 3600 }]
```

Шалгах — `204` буюу `200` ирвэл болсон:

```bash
curl -s -o /dev/null -w "%{http_code}\n" -X OPTIONS \
  "https://<account-id>.r2.cloudflarestorage.com/<bucket>/test.png" \
  -H "Origin: http://localhost:3000" -H "Access-Control-Request-Method: PUT"
```

## Supabase

| Хэсэг | Төлөв |
| --- | --- |
| Postgres | Идэвхтэй — shared pooler (`6543` апп, `5432` migration). |
| Auth | Ашиглахгүй. Supabase-ийн токеноор нэвтрэхгүй (401). |
| Storage | Ашиглагдахгүй — зураг **Cloudflare R2** дээр. Supabase-ыг сонговол `product-images` bucket автоматаар үүснэ. |

Холболтын мөрөнд нууц үгийн тусгай тэмдэгтийг URL-encode хийнэ (`@` → `%40`).

**Auth.** Нэвтрэлт зөвхөн утасны OTP. Нууц үг, и-мэйл, Supabase токеноор нэвтрэх зам байхгүй.
И-мэйл нь зөвхөн холбоо барих хаяг: `POST /api/me/email/change` → `POST /api/me/email/verify`.
`Customer.passwordHash` багана хуучин өгөгдлийн хамт үлдсэн, уншигдахгүй.

Токен зөвхөн HttpOnly cookie-д (`itgel_c` 30 хоног, `itgel_a` 12 цаг; Secure, SameSite=Lax, Domain-гүй).
Хариунд, localStorage-д байхгүй. Cookie-оор бичих хүсэлт бүр `CORS_ORIGIN`-д байгаа Origin шаардана.
Production-д `CORS_ORIGIN` хоосон эсвэл `*` бол зөвхөн `https://itgelshop.mn`,
`https://admin.itgelshop.mn` зөвшөөрч, логт анхааруулна.

**Postgres руу шилжих.** Dashboard → Project Settings → Database → Connection string → Prisma
хэсгээс хоёр мөрийг хуулж `.env`-д тавиад:

```bash
npx prisma migrate deploy
```

`SUPABASE_SECRET_KEY` нь RLS-ийг тойрдог тул зөвхөн backend дээр, `.env`-д (git-д ордоггүй)
байна. Frontend-д зөвхөн `SUPABASE_PUBLISHABLE_KEY` хэрэглэнэ.

## Нэмэлт тэмдэглэл

### Monorepo root-оос Vercel CLI deploy

Backend-ийн project-ийг сонгосны дараа `backend/vercel.json`-ийг зааж байршуулна:

```bash
vercel deploy --prod --yes --local-config backend/vercel.json --regions hnd1
```

Тохиргоонд cron, PDF-ийн asset болон API-ийн бүс байна. Root-оос config-гүй
deploy хийвэл backend доторх бүс хэрэгжихгүй байж болно. Deploy дуусмагц
`vercel inspect`-ийн function нь `[hnd1]`, `/health`-ийн `x-vercel-id` нь
`::hnd1::` болохыг шалгана. Build machine-ийн `iad1` нь function-ийн ажиллах
бүсийг хэлэхгүй. [Vercel-ийн бүсийн тохиргоо](https://vercel.com/docs/functions/configuring-functions/region).

Промптод байхгүй ч ажиллахад шаардлагатай тул нэмсэн зүйлс:

- `POST /api/admin/auth/login` ба `AdminUser` хүснэгт — админ JWT авах гарц.
- `GET/PATCH /api/me`, `GET /api/me/orders` — дизайны «07 Профайл» дэлгэцэд шаардлагатай.
  `Customer`-т хадгалсан хаяг (`district`, `khoroo`, `addressText`) ба мэдэгдлийн
  3 тохиргоо (`notifyPayment`, `notifyArrival`, `notifyPromo`) нэмэгдсэн.
- `PATCH /api/admin/products/:id/images`, `PATCH /api/admin/batches/:id` (жин, ETA),
  `GET /api/admin/reports/summary`, `GET /api/admin/settings/audit`.
- `Setting.deliveryFees` (дүүрэг → хураамж) — хүргэлтийн хураамжийг тохиргооноос удирдана.
  `deliveryDailyLimit` багана үлдсэн ч ашиглагдахгүй.
- `Order`-т timeline-ий огноонууд (`confirmedAt`, `arrivedAt`, …) ба `arrivalNotifiedAt`.
- Бэлэн бараа захиалахад үлдэгдэл хасагдаж, 0 болбол `SOLD_OUT` болно.
- `Payment` дэвтэр, `POST /admin/orders/:id/payments` (төлбөр), `.../refunds` (буцаалт),
  `.../items/:itemId/cancel` (мөр цуцлах), `POST /admin/orders/bulk-status`.

## Үлдсэн цоорхой

- **Төлбөрийн систем холбоогүй** — QPay, банкны интеграц байхгүй, шилжүүлгийг гараар
  шалгаж бүртгэнэ. `Payment.reference` талбар нь гүйлгээний утгыг хадгалахад бэлэн.
- **Хуудаслалт** — API нь `meta.pages` буцаадаг ч frontend хэрэглэдэггүй.
- **`types.ts` гараар зохицуулагддаг** — `openapi.yaml`-аас үүсгэдэг болговол backend-тэй
  салахгүй.
