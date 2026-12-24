-- «Бүрэн төлсөн ч Шинэ» захиалга. Зөвхөн уншина. Хэрэглэгчийн мэдээлэл гаргахгүй.
-- auto = t: сүүлийн 48 цагт QPay төлбөр орсон, deploy хийсний дараах эхний cron баталгаажуулахыг оролдоно.
SELECT o.code,
       (o."createdAt" AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Ulaanbaatar')::date AS day,
       CASE WHEN o."isLeasing" THEN o."leasingFee" ELSE o.subtotal END AS need,
       o."paidAmount" - o."refundedAmount" AS paid,
       string_agg(DISTINCT p.method::text, ', ') AS methods,
       coalesce(bool_or(p.method = 'QPAY' AND p."createdAt" > (now() AT TIME ZONE 'UTC') - interval '48 hours'), false) AS auto,
       EXISTS (SELECT 1 FROM "MoneyException" m WHERE m."orderId" = o.id AND m.status = 'OPEN') AS alert
FROM "Order" o
LEFT JOIN "Payment" p ON p."orderId" = o.id AND p.kind = 'PAYMENT'
WHERE o.status = 'NEW'
  AND o."deletedAt" IS NULL
  AND o."paidAmount" - o."refundedAmount" - CASE WHEN o."isLeasing" THEN o."shopPaidAmount" ELSE 0 END
      >= CASE WHEN o."isLeasing" THEN o."leasingFee" ELSE o.subtotal END
GROUP BY o.id
ORDER BY o."createdAt";
