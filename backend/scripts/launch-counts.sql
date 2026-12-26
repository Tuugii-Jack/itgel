-- Нээлтийн тоо. ЗӨВХӨН УНШИНА, хэрэглэгчийн мэдээлэл гаргахгүй.
--   Өмнө:  ops/backup/read.sh -f backend/scripts/launch-counts.sql
--   Дараа: ops/backup/read.sh -v since='2026-12-25 03:00' -f backend/scripts/launch-counts.sql   (cron ажиллуулсан цаг, UTC)
\pset footer off
\pset null '-'
-- Дүрэм Setting мөрөөс уншигддаг: мөр алга бол бүх тоо чимээгүй 0 гарна. Тиймээс зогсоно.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM "Setting") THEN RAISE EXCEPTION 'Setting мөр алга: тоог бодох боломжгүй. Зогсоод шалгана уу.'; END IF;
END $$;
-- `cancelledAt` багана migration-аас өмнө байхгүй тул to_jsonb-ээр уншина.
-- Шинэ cron-ы цуцлах дүрэм (lib/unpaidCancel.ts, orders/lifecycle.ts): NEW, мөнгө огт ороогүй.
WITH moment AS (
  SELECT now() AT TIME ZONE 'UTC' AS now
),
closing AS (
  SELECT r.id FROM "ProductRound" r, moment
  WHERE r."deletedAt" IS NULL AND r.status = 'ACTIVE' AND r."closeAt" <= now
),
unpaid AS (
  SELECT o.id, o."createdAt",
         s."unpaidCancelHours" > 0 AND o."createdAt" <= now - s."unpaidCancelHours" * interval '1 hour' AS timed_out,
         s."autoCloseOnDeadline" AND EXISTS (SELECT 1 FROM "OrderItem" i JOIN closing c ON c.id = i."roundId" WHERE i."orderId" = o.id AND i."cancelledAt" IS NULL) AS round_over,
         o."qpayInvoiceId" IS NOT NULL OR EXISTS (SELECT 1 FROM "QpayInvoice" q WHERE q."orderId" = o.id) AS has_qr
  FROM "Order" o, "Setting" s, moment
  WHERE o."deletedAt" IS NULL AND o.status = 'NEW' AND o."paidAmount" = 0
    AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId" = o.id AND p.kind = 'PAYMENT')
)
SELECT 1 AS "№", 'Цуцлагдах болзолтой төлөөгүй захиалга' AS "Одоо", count(*) AS "Тоо" FROM unpaid WHERE timed_out OR round_over
UNION ALL SELECT 2, '  үүнээс QR үүсгэсэн: QPay-ээс асуугаад, төлсөн бол цуцлахгүй', count(*) FROM unpaid WHERE (timed_out OR round_over) AND has_qr
UNION ALL SELECT 3, 'Хаагдах тойрог', count(*) FROM closing
UNION ALL SELECT 4, '  тэдгээрийн төлсөн захиалга «Зам дээр» болно', count(DISTINCT o.id) FROM "Order" o JOIN "OrderItem" i ON i."orderId" = o.id AND i."cancelledAt" IS NULL JOIN closing c ON c.id = i."roundId" WHERE o."deletedAt" IS NULL AND o.status IN ('CONFIRMED', 'IN_BATCH')
UNION ALL SELECT 5, 'Цуцлагдсан захиалгын нээлттэй QR', count(DISTINCT q."orderId") FROM "QpayInvoice" q JOIN "Order" o ON o.id = q."orderId" WHERE o.status = 'CANCELLED' AND to_jsonb(q)->>'cancelledAt' IS NULL AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."orderId" = o.id AND p.kind = 'PAYMENT')
UNION ALL SELECT 6, 'Нээлттэй шалгах төлбөр', count(*) FROM "MoneyException" WHERE status = 'OPEN'
ORDER BY 1;

\if :{?since}
SELECT 1 AS "№", 'Систем цуцалсан' AS "Cron-ы дараа", count(DISTINCT "entityId") AS "Тоо" FROM "AuditLog" WHERE "createdAt" >= :'since' AND actor = 'system' AND entity = 'Order' AND action = 'STATUS_CHANGE' AND after->>'status' = 'CANCELLED'
UNION ALL SELECT 2, 'Систем баталгаажуулсан', count(*) FROM "Order" WHERE "confirmedAt" >= :'since'
UNION ALL SELECT 3, 'Шинээр олдсон QPay төлбөр', count(*) FROM "Payment" WHERE "createdAt" >= :'since' AND kind = 'PAYMENT' AND method = 'QPAY'
UNION ALL SELECT 4, 'Хаагдсан тойрог', coalesce(sum((after->>'count')::int), 0) FROM "AuditLog" WHERE "createdAt" >= :'since' AND action = 'AUTO_CLOSE'
UNION ALL SELECT 5, 'Шинэ шалгах төлбөр', count(*) FROM "MoneyException" WHERE "createdAt" >= :'since'
ORDER BY 1;
\endif
