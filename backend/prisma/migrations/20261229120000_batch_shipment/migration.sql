-- «Замд болгох»: нэг дарах бүрийн бүртгэл. Ямар бараа, хэдэн ширхэг гарсан, хэн, хэзээ, буцаасан эсэх. Багц нь өөрөө хэвээр "Batch".
CREATE TABLE "BatchShipment" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "createdBatch" BOOLEAN NOT NULL DEFAULT false,
    "lines" JSONB NOT NULL,
    "actor" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "undoneAt" TIMESTAMP(3),
    "undoneBy" TEXT,

    CONSTRAINT "BatchShipment_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "BatchShipment_batchId_idx" ON "BatchShipment"("batchId");
ALTER TABLE "BatchShipment" ADD CONSTRAINT "BatchShipment_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "Batch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Шинэ хүснэгт API-гаар (Supabase) нээлттэй болохгүй.
ALTER TABLE "BatchShipment" ENABLE ROW LEVEL SECURITY;
