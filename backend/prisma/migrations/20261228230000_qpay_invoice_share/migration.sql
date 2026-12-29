-- Олон захиалгыг нэг QR-аар төлөх: нэхэмжлэл аль захиалгын хэдийг хамарсан бэ. Ганц захиалгын нэхэмжлэлд мөр байхгүй.
CREATE TABLE "QpayInvoiceShare" (
    "invoiceId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,
    "purpose" TEXT NOT NULL DEFAULT 'ORDER',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "QpayInvoiceShare_pkey" PRIMARY KEY ("invoiceId", "orderId")
);
CREATE INDEX "QpayInvoiceShare_orderId_idx" ON "QpayInvoiceShare"("orderId");
ALTER TABLE "QpayInvoiceShare" ADD CONSTRAINT "QpayInvoiceShare_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "QpayInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "QpayInvoiceShare" ADD CONSTRAINT "QpayInvoiceShare_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
-- Шинэ хүснэгт API-гаар (Supabase) нээлттэй болохгүй.
ALTER TABLE "QpayInvoiceShare" ENABLE ROW LEVEL SECURITY;
