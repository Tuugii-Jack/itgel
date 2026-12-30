-- Урьдчилсан захиалга эхлэх цаг. Зөвхөн нэмэлт: хуучин гаргалт бүр NULL, шууд нээлттэй хэвээр.
ALTER TABLE "ProductRound" ADD COLUMN "startAt" TIMESTAMP(3);
ALTER TABLE "ProductRound" ADD COLUMN "showBeforeStart" BOOLEAN NOT NULL DEFAULT false;
CREATE INDEX "ProductRound_startAt_idx" ON "ProductRound"("startAt");
