-- Ирэлт бүрийн карго, агуулахын хоног. Зөвхөн нэмэлт: байгаа мөрийг өөрчлөхгүй, хуучин ирэлтийн түүх зохиохгүй.
-- Хуучин код энэ хоёр хүснэгт, гурван баганыг уншдаггүй тул буцаахад саадгүй.
CREATE TABLE "Arrival" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "skuKey" TEXT NOT NULL DEFAULT '',
    "selections" JSONB NOT NULL DEFAULT '{}',
    "cargoFee" INTEGER NOT NULL DEFAULT 0,
    "arrivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actor" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'ARRIVAL',
    "undoneAt" TIMESTAMP(3),
    "undoneBy" TEXT,

    CONSTRAINT "Arrival_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "Arrival_cargoFee_check" CHECK ("cargoFee" >= 0)
);
CREATE INDEX "Arrival_roundId_arrivedAt_idx" ON "Arrival"("roundId", "arrivedAt");
CREATE INDEX "Arrival_groupId_idx" ON "Arrival"("groupId");
CREATE INDEX "Arrival_arrivedAt_idx" ON "Arrival"("arrivedAt");
ALTER TABLE "Arrival" ADD CONSTRAINT "Arrival_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "ProductRound"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "ArrivalAllocation" (
    "id" TEXT NOT NULL,
    "arrivalId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "cargoFee" INTEGER NOT NULL DEFAULT 0,
    "arrivedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ArrivalAllocation_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "ArrivalAllocation_qty_check" CHECK ("qty" > 0),
    CONSTRAINT "ArrivalAllocation_cargoFee_check" CHECK ("cargoFee" >= 0)
);
CREATE UNIQUE INDEX "ArrivalAllocation_arrivalId_orderItemId_key" ON "ArrivalAllocation"("arrivalId", "orderItemId");
CREATE INDEX "ArrivalAllocation_orderItemId_idx" ON "ArrivalAllocation"("orderItemId");
ALTER TABLE "ArrivalAllocation" ADD CONSTRAINT "ArrivalAllocation_arrivalId_fkey" FOREIGN KEY ("arrivalId") REFERENCES "Arrival"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ArrivalAllocation" ADD CONSTRAINT "ArrivalAllocation_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "OrderItem" ADD COLUMN "cargoUnitFee" INTEGER;
ALTER TABLE "OrderItem" ADD COLUMN "cargoPrepaid" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "storageSettled" INTEGER NOT NULL DEFAULT 0;

-- Шинэ хүснэгт API-гаар (Supabase) нээлттэй болохгүй.
ALTER TABLE "Arrival" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "ArrivalAllocation" ENABLE ROW LEVEL SECURITY;
