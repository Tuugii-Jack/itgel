# Өгөгдөл ба API

Schema: `backend/prisma/schema.prisma`. Route: `backend/src/routes`. Үндсэн prefix `/api`.

| Бүлэг | Гол өгөгдөл |
|---|---|
| Каталог | Category, OptionType, Product, ProductRound, ProductVariant, SizeChartRow, SKU/сонголтын үнэ |
| Хэрэглэгч/эрх | Customer, AdminUser, AdminLoginPhone, PhoneOtp, сессийн tokenVersion |
| Захиалга | Order, OrderItem, QpayInvoice, Payment |
| Ачаа/олголт | Batch (дотоод), BatchShipment, Arrival, ArrivalAllocation, BatchArrivalNote, ирсэн/олгосон qty, олголтын баримт |
| Лизинг | ItgelSettlement, ItgelSettlementPayment, allocation, ready-transfer |
| Гаднын үйлчилгээ | SmsDispatch, MoneyException, AuditLog, Setting |

Public: `/products`, `/categories`, `/home`, `/store`, `/time`, `/auth`, `/me`, `/orders`, `/qpay`.
Admin: `/admin/orders`, `/products`, `/rounds`, `/cargo`, `/batches`, `/handover`, `/deliveries`,
`/returns`, `/customers`, `/reports`, `/settings`, `/staff`, `/leasing-settlements`,
`/payment-alerts`, `/work`.
Leasing: `/leasing/orders`, `/customers`, `/products`, `/finance`, `/sms`, `/settings`, `/work`.

Мөнгөний бичилт, нөөц, олголтод transaction/lock хэрэглэнэ. QPay callback idempotent.

**Түгжээний нэг дараалал** (`backend/src/lib/orderLock.ts`): 1) захиалгууд, 2) гаргалтууд, 3) сонголтын үлдэгдэл; захиалга, гаргалтыг id-ийн
дарааллаар. Хоёр зам урвуугаар авбал бие биенээ хүлээж, Postgres нэгийг нь `40P01`-ээр унагаана: хэрэглэгч 500 авна.

- Захиалга, үлдэгдэл, багц хөдөлгөдөг transaction-ыг `prisma.$transaction` биш, `lockedTransaction`-оор нээнэ. Түгжирвэл гурав хүртэл удаа дахин
  ажиллуулна. Энэ нь нөөц хамгаалалт: дараалал зөв бол ажиллахгүй.
- Дотор нь QPay, SMS, и-мэйл дуудахгүй: давтагдана. Дуудвал тест унана (`assertOutsideRetry`), production-д логт `[retry]` гарна.
- Дотроос нь гаднах хувьсагчид нэмж бичихгүй. Олон гаргалт хөдөлгөх бол бүгдийг нь `lockRounds`-оор урьдчилж түгжинэ.
- Гаргалтыг захиалгатай нь өөрчлөх (замд гаргах, буцаах) бол `lockRoundsWithOrders`. Анхааруулгын advisory түгжээ захиалгын түгжээний дараа.
- Өөрийн захиалгаа түгжсэн зам бусдын хугацаа дууссан захиалгыг хүлээхгүй, алгасна (`lockFreeOrders`).
Payment ба Itgel allocation дүн, захиалгын кэш, үлдэгдлийг хооронд нь тулган шалгана.
API бүрийн бодит эрх, input, return type-ийн эх сурвалж нь код ба тест; энэ тэмдэглэл тойм.

Бүрэн статик лавлах: [[13 API лавлах]], [[14 Өгөгдлийн лавлах]].
`scripts/sync-obsidian.mjs` ажиллуулахад кодын бүтэцтэй хамт шинэчлэгдэнэ.
