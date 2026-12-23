-- Төлбөрийн бүртгэлтэй захиалга, хэрэглэгч, тооцооны төлбөрийг сан өөрөө устгуулахгүй (CASCADE → RESTRICT).
-- Зөвхөн constraint солино: мөр, багана устгахгүй. Хүснэгт бүрд нэг ALTER тул завсарт хамгаалалтгүй үлдэхгүй.
ALTER TABLE "Payment"
  DROP CONSTRAINT "Payment_orderId_fkey",
  ADD CONSTRAINT "Payment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "QpayInvoice"
  DROP CONSTRAINT "QpayInvoice_orderId_fkey",
  ADD CONSTRAINT "QpayInvoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ItgelSettlementPaymentLine"
  DROP CONSTRAINT "ItgelSettlementPaymentLine_paymentId_fkey",
  ADD CONSTRAINT "ItgelSettlementPaymentLine_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "ItgelSettlementPayment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "RefundPayout"
  DROP CONSTRAINT "RefundPayout_customerId_fkey",
  ADD CONSTRAINT "RefundPayout_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
