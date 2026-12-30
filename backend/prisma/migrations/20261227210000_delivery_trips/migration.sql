-- Жолоочид өгсөн хүргэлт: захиалгын "Delivery" мөр хэвээр, гарсан бараа бүр ширхэгээрээ тусдаа. Зөвхөн нэмнэ.
ALTER TABLE "OrderItem" ADD COLUMN "deliveryChosenAt" TIMESTAMP(3);
ALTER TABLE "Setting" ADD COLUMN "deliveryBusy" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "DeliveryTrip" (
    "id" TEXT NOT NULL,
    "deliveryId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "courierId" TEXT,
    "courierName" TEXT NOT NULL,
    "district" TEXT NOT NULL,
    "khoroo" TEXT,
    "addressText" TEXT,
    "chosenAt" TIMESTAMP(3) NOT NULL,
    "givenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" TIMESTAMP(3),
    "returnedAt" TIMESTAMP(3),

    CONSTRAINT "DeliveryTrip_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "DeliveryTripItem" (
    "id" TEXT NOT NULL,
    "tripId" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "qty" INTEGER NOT NULL,
    "chosenAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "DeliveryTripItem_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "DeliveryTrip_orderId_idx" ON "DeliveryTrip"("orderId");
CREATE UNIQUE INDEX "DeliveryTrip_deliveryId_batchId_key" ON "DeliveryTrip"("deliveryId", "batchId");
CREATE INDEX "DeliveryTrip_deliveredAt_returnedAt_idx" ON "DeliveryTrip"("deliveredAt", "returnedAt");
CREATE UNIQUE INDEX "DeliveryTripItem_tripId_orderItemId_key" ON "DeliveryTripItem"("tripId", "orderItemId");
CREATE INDEX "DeliveryTripItem_orderItemId_idx" ON "DeliveryTripItem"("orderItemId");

-- Захиалга устгагдвал (хугацаа дууссан цэвэрлэгээ) хамт устна: өмнөх хувилбарын цэвэрлэгээг ч зогсоохгүй.
ALTER TABLE "DeliveryTrip" ADD CONSTRAINT "DeliveryTrip_deliveryId_fkey" FOREIGN KEY ("deliveryId") REFERENCES "Delivery"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryTrip" ADD CONSTRAINT "DeliveryTrip_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryTrip" ADD CONSTRAINT "DeliveryTrip_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeliveryTripItem" ADD CONSTRAINT "DeliveryTripItem_tripId_fkey" FOREIGN KEY ("tripId") REFERENCES "DeliveryTrip"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DeliveryTripItem" ADD CONSTRAINT "DeliveryTripItem_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Нийтийн API (PostgREST)-аар уншигдахгүй: сервер өөрөө холбогддог.
ALTER TABLE "DeliveryTrip" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "DeliveryTripItem" ENABLE ROW LEVEL SECURITY;
