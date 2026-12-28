-- Төлөгдөлгүй цуцлагдсан, эсвэл сагсандаа өөрчилсөн захиалгын бараа хүний сагсанд буцна. Серверт тул төхөөрөмж бүрт ижил, давхардахгүй.
CREATE TABLE "CartLine" (
    "id" TEXT NOT NULL,
    "customerId" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "selections" JSONB NOT NULL DEFAULT '{}',
    "skuKey" TEXT NOT NULL DEFAULT '',
    "qty" INTEGER NOT NULL,
    "seenPrice" INTEGER NOT NULL,
    "fromOrderId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CartLine_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "CartLine_customerId_roundId_skuKey_key" ON "CartLine"("customerId", "roundId", "skuKey");
CREATE INDEX "CartLine_roundId_idx" ON "CartLine"("roundId");
ALTER TABLE "CartLine" ADD CONSTRAINT "CartLine_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CartLine" ADD CONSTRAINT "CartLine_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "ProductRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Шинэ хүснэгт API-гаар (Supabase) нээлттэй болохгүй.
ALTER TABLE "CartLine" ENABLE ROW LEVEL SECURITY;
