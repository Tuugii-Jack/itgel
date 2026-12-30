-- Барааны төрлийн бэлэн жагсаалтад админы нэмсэн нэр («Урт», «Хээ»). Барааны өөрийнх нь төрөл "ProductVariant"-д хэвээр: энд нэмэх, хасах нь түүнд нөлөөлөхгүй.
CREATE TABLE "OptionType" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "OptionType_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "OptionType_key_key" ON "OptionType"("key");
-- Шинэ хүснэгт API-гаар (Supabase) нээлттэй болохгүй.
ALTER TABLE "OptionType" ENABLE ROW LEVEL SECURITY;
