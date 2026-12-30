-- Нээлтийн өмнөх туршилтын өгөгдлийг цэвэрлэнэ. Дангаараа ажиллуулахгүй: ops/cleanup/test-data.sh дуудна.
-- `apply` = DELETE биш бол бүгдийг хийж үзээд БУЦААНА: юу ч өөрчлөгдөхгүй, тоо л гарна.
--   Үлдэнэ:  бараа, зураг, ангилал, зар, тохиргоо, админ, ажилтан, нэвтрэх дугаар, гаргалт (үнэ, сонголттойгоо), үйлдлийн түүх
--            хүргэгч ба дүүрэг, барааны төрлийн жагсаалт
--   Устана:  хэрэглэгч ба сагс, захиалга, төлбөр, QR, багц, ирэлт, хүргэлт, лизингийн тооцоо, SMS, нэвтрэх код, анхааруулга, буцаалт
-- Шинэ хүснэгт нэмбэл доорх `gone` эсвэл `kept`-ийн аль нэгд заавал бичнэ: `backend/tests/cleanupTables.isolated.test.ts` шалгана.
\set ON_ERROR_STOP on
\pset footer off
\pset null '-'
SELECT :'apply' = 'DELETE' AS go \gset

BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE "Customer", "Order", "OrderItem", "Payment", "QpayInvoice", "ItgelSettlement", "ItgelSettlementPayment", "ProductRound", "RoundSkuStock" IN ACCESS EXCLUSIVE MODE;

\echo
\echo '1. Устах төлбөр, сараар, аргаар (Улаанбаатарын цаг)'
SELECT to_char("createdAt" + interval '8 hours', 'YYYY-MM') AS "Сар", CASE kind::text WHEN 'PAYMENT' THEN 'Орлого' ELSE 'Буцаалт' END AS "Төрөл", method::text AS "Арга",
       coalesce("payeeKind"::text, 'хуучин') AS "Хэний данс", count(*) AS "Мөр", sum(amount) AS "Дүн, ₮"
FROM "Payment" GROUP BY 1, 2, 3, 4 ORDER BY 1, 2, 3, 4;
SELECT coalesce(sum(amount) FILTER (WHERE kind = 'PAYMENT'), 0) AS "Нийт орлого", coalesce(sum(amount) FILTER (WHERE kind = 'REFUND'), 0) AS "Нийт буцаалт",
       coalesce(sum(amount) FILTER (WHERE kind = 'PAYMENT' AND method = 'QPAY'), 0) AS "Үүнээс QPay" FROM "Payment";
\echo '2. Лизингийн тооцоо'
SELECT status AS "Төлөв", count(*) AS "Мөр", sum(amount) AS "Дүн", sum("paidAmount") AS "Төлсөн" FROM "ItgelSettlement" GROUP BY 1 ORDER BY 1;

-- QPay дээр нээлттэй QR-тай захиалгыг устгавал дараа нь төлсөн мөнгө эзэнгүй болно.
DO $$ DECLARE n int; BEGIN
  SELECT count(*) INTO n FROM "QpayInvoice" q WHERE q."cancelledAt" IS NULL AND NOT EXISTS (SELECT 1 FROM "Payment" p WHERE p."qpayInvoiceId" = q.id)
    AND NOT EXISTS (SELECT 1 FROM "ItgelSettlementPayment" s WHERE s.id = q."settlementPaymentId" AND s.status = 'CONFIRMED');
  IF n > 0 THEN RAISE EXCEPTION 'QPay дээр хаагдаагүй % QR байна. Эхлээд backend/scripts/close-open-qrs.ts ажиллуулна. Юу ч өөрчлөөгүй.', n; END IF;
END $$;

CREATE FUNCTION pg_temp.rows_of(names text[]) RETURNS TABLE (tab text, n bigint) LANGUAGE plpgsql AS $$
DECLARE t text; BEGIN FOREACH t IN ARRAY names LOOP tab := t; EXECUTE format('SELECT count(*) FROM %I', t) INTO n; RETURN NEXT; END LOOP; END $$;
CREATE TEMP TABLE gone (tab text) ON COMMIT DROP;
INSERT INTO gone VALUES ('MoneyException'), ('ItgelSettlementPaymentLine'), ('ItgelSettlement'), ('Payment'), ('QpayInvoiceShare'), ('QpayInvoice'), ('ItgelSettlementPayment'), ('RefundPayout'),
  ('DeliveryTripItem'), ('DeliveryTrip'), ('Delivery'), ('ArrivalAllocation'), ('Arrival'), ('OrderItem'), ('ReadyStockTransferLine'), ('ReadyStockTransfer'), ('Order'), ('BatchArrivalNote'), ('BatchShipment'), ('Batch'),
  ('PhoneOtp'), ('EmailOtp'), ('PhoneVerification'), ('CheckoutIdempotency'), ('ActorIdempotency'), ('SmsDispatch'), ('CartLine'), ('Customer');
CREATE TEMP TABLE kept (tab text) ON COMMIT DROP;
INSERT INTO kept VALUES ('Category'), ('OptionType'), ('Product'), ('ProductRound'), ('RoundOptionPrice'), ('RoundSkuStock'), ('RoundCargoFee'), ('ProductVariant'), ('SizeChartRow'),
  ('AdminUser'), ('AdminLoginPhone'), ('Courier'), ('CourierArea'), ('Ad'), ('Setting'), ('AuditLog');
-- Үлдэх, устах нь шийдэгдээгүй хүснэгттэй бол эхлэхгүй.
DO $$ DECLARE bad text; BEGIN
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO bad FROM pg_class c WHERE c.relkind IN ('r', 'p') AND c.relnamespace = 'public'::regnamespace AND c.relname NOT LIKE '\_prisma%'
    AND c.relname::text NOT IN (SELECT tab FROM gone UNION ALL SELECT tab FROM kept);
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Үлдэх, устах нь ангилагдаагүй хүснэгт: %. Юу ч өөрчлөөгүй.', bad; END IF;
END $$;
CREATE TEMP TABLE kept_before ON COMMIT DROP AS SELECT c.relname::text AS tab, r.n FROM pg_class c, LATERAL pg_temp.rows_of(ARRAY[c.relname::text]) r
  WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace AND c.relname::text NOT IN (SELECT tab FROM gone);
-- Гаргалтын үнэ, төлөв, үлдэгдэл өөрчлөгдөхгүй: зөвхөн устсан багцын холбоос, захиалгын барьсан тоо арилна.
CREATE FUNCTION pg_temp.rounds_mark() RETURNS text LANGUAGE sql AS $$
  SELECT md5(string_agg(concat_ws('|', id, "productId", "roundNo", "sellPrice", "costPrice", "closeAt", status, stock, "ownerKind", "ownerAdminId", note, "deletedAt"), ',' ORDER BY id)) FROM "ProductRound" $$;
CREATE TEMP TABLE mark ON COMMIT DROP AS SELECT pg_temp.rounds_mark() AS rounds, (SELECT md5(string_agg(p::text, ',' ORDER BY p.id)) FROM "Product" p) AS products, (SELECT md5(string_agg(s::text, ',')) FROM "Setting" s) AS settings,
  (SELECT md5(string_agg(a.id || a.role || a."isActive", ',' ORDER BY a.id)) FROM "AdminUser" a) AS admins;

\echo '3. Устах мөр'
CREATE TEMP TABLE gone_before ON COMMIT DROP AS SELECT * FROM pg_temp.rows_of((SELECT array_agg(tab) FROM gone));
SELECT tab AS "Хүснэгт", n AS "Мөр" FROM gone_before WHERE n > 0 ORDER BY n DESC;

DELETE FROM "MoneyException";
DELETE FROM "ItgelSettlementPaymentLine";
DELETE FROM "ItgelSettlement";
DELETE FROM "Payment";
DELETE FROM "QpayInvoiceShare";
DELETE FROM "QpayInvoice";
DELETE FROM "ItgelSettlementPayment";
DELETE FROM "RefundPayout";
DELETE FROM "DeliveryTripItem";
DELETE FROM "DeliveryTrip";
DELETE FROM "Delivery";
UPDATE "OrderItem" SET "readyTransferId" = NULL WHERE "readyTransferId" IS NOT NULL;
DELETE FROM "ReadyStockTransferLine";
DELETE FROM "ReadyStockTransfer";
DELETE FROM "ArrivalAllocation";
DELETE FROM "Arrival";
DELETE FROM "OrderItem";
DELETE FROM "Order";
UPDATE "ProductRound" SET "batchId" = NULL WHERE "batchId" IS NOT NULL;
DELETE FROM "BatchArrivalNote";
DELETE FROM "BatchShipment";
DELETE FROM "Batch";
DELETE FROM "PhoneOtp";
DELETE FROM "EmailOtp";
DELETE FROM "PhoneVerification";
DELETE FROM "CheckoutIdempotency";
DELETE FROM "ActorIdempotency";
DELETE FROM "SmsDispatch";
DELETE FROM "CartLine";
DELETE FROM "Customer";
UPDATE "ProductRound" SET reserved = 0, available = stock WHERE "closeAt" IS NULL AND (reserved <> 0 OR available <> stock);
UPDATE "RoundSkuStock" SET reserved = 0, available = stock WHERE reserved <> 0 OR available <> stock;

DO $$ DECLARE bad text; BEGIN
  SELECT string_agg(tab || '=' || n, ', ') INTO bad FROM pg_temp.rows_of((SELECT array_agg(tab) FROM gone)) WHERE n > 0;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Бүрэн устаагүй: %', bad; END IF;
  SELECT string_agg(b.tab || ' ' || b.n || '→' || a.n, ', ') INTO bad FROM kept_before b JOIN pg_temp.rows_of((SELECT array_agg(tab) FROM kept_before)) a USING (tab) WHERE a.n <> b.n;
  IF bad IS NOT NULL THEN RAISE EXCEPTION 'Үлдэх ёстой хүснэгт өөрчлөгдсөн: %', bad; END IF;
  IF (SELECT rounds <> pg_temp.rounds_mark() OR products <> (SELECT md5(string_agg(p::text, ',' ORDER BY p.id)) FROM "Product" p) OR settings <> (SELECT md5(string_agg(s::text, ',')) FROM "Setting" s)
        OR admins <> (SELECT md5(string_agg(a.id || a.role || a."isActive", ',' ORDER BY a.id)) FROM "AdminUser" a) FROM mark)
  THEN RAISE EXCEPTION 'Бараа, гаргалт, тохиргоо эсвэл админ өөрчлөгдсөн.'; END IF;
END $$;

\echo '4. Үлдсэн мөр (өмнөхтэйгөө ижил)'
SELECT tab AS "Хүснэгт", n AS "Мөр" FROM kept_before WHERE n > 0 ORDER BY tab;
\echo '5. Бэлэн барааны үлдэгдэл: бодит тоотой гараар тулгана'
SELECT "ownerKind"::text AS "Эзэн", status::text AS "Төлөв", count(*) AS "Гаргалт", sum(stock) AS "Үлдэгдэл" FROM "ProductRound" WHERE "closeAt" IS NULL AND "deletedAt" IS NULL GROUP BY 1, 2 ORDER BY 1, 2;

\if :go
COMMIT;
\echo 'ЦЭВЭРЛЭСЭН.'
\else
ROLLBACK;
\echo 'ТУРШИЛТ: бүгдийг буцаасан, юу ч өөрчлөгдөөгүй.'
\endif
