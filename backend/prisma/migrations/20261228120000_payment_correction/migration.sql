-- Буруу бүртгэсэн төлбөрийг залруулсан эсрэг мөр. Зөвхөн нэмнэ: өмнөх мөр, өмнөх код хэвээр ажиллана.
ALTER TABLE "Payment" ADD COLUMN "correctsId" TEXT;

-- Нэг төлбөрийг хоёр удаа залруулахгүй.
CREATE UNIQUE INDEX "Payment_correctsId_key" ON "Payment"("correctsId");

ALTER TABLE "Payment" ADD CONSTRAINT "Payment_correctsId_fkey" FOREIGN KEY ("correctsId") REFERENCES "Payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
