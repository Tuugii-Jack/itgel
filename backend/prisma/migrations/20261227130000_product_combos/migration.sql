-- Хослол бүрийн үнэ, зураг, «Байхгүй» тэмдэг: [{ selections, price?, image?, unavailable? }]. Зөвхөн нэмнэ, хуучин бараа хоосон.
ALTER TABLE "Product" ADD COLUMN "combos" JSONB NOT NULL DEFAULT '[]';
