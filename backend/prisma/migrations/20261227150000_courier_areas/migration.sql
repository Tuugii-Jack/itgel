-- Хүргэгч, хариуцах дүүрэг/аймаг. Зөвхөн нэмнэ: өмнө бичсэн "courierName", түүх хэвээр.
CREATE TABLE "Courier" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Courier_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CourierArea" (
    "place" TEXT NOT NULL,
    "courierId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CourierArea_pkey" PRIMARY KEY ("place")
);

ALTER TABLE "Delivery" ADD COLUMN "courierId" TEXT, ADD COLUMN "courierManual" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX "CourierArea_courierId_idx" ON "CourierArea"("courierId");
CREATE INDEX "Delivery_courierId_idx" ON "Delivery"("courierId");

ALTER TABLE "CourierArea" ADD CONSTRAINT "CourierArea_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Delivery" ADD CONSTRAINT "Delivery_courierId_fkey" FOREIGN KEY ("courierId") REFERENCES "Courier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Нийтийн API (PostgREST)-аар уншигдахгүй: сервер өөрөө холбогддог.
ALTER TABLE "Courier" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CourierArea" ENABLE ROW LEVEL SECURITY;
