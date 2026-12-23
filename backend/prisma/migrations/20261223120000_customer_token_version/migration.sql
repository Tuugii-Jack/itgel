-- Хэрэглэгчийн токены хувилбар. Зөвхөн нэмэлт: хуучин код энэ баганатай ч хэвээр ажиллана.
-- Шинэ код энэ баганагүй санд Customer уншиж чадахгүй тул API-г deploy хийхээс ӨМНӨ ажиллуулна.
ALTER TABLE "Customer" ADD COLUMN "tokenVersion" INTEGER NOT NULL DEFAULT 0;
