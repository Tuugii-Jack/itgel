-- Бэлэн барааны зарагдах тоо (available) үлдэгдэлтэйгээ зөрсөн гаргалтууд. ЗӨВХӨН УНШИНА.
--   ops/backup/read.sh -f backend/scripts/ready-stock-mismatch.sql
-- Хуучин код сонголтгүй барааны үлдэгдлийг засахад available-ийг шинэчилдэггүй байсан: дэлгүүр буруу тоогоор зарна.
-- Засах: шинэ админаар «Бэлэн бараа» → «Үлдэгдэл засах» → «Хадгалах».
\pset footer on
SELECT p.name AS "Бараа", r."roundNo" AS "Гаргалт", r.status AS "Төлөв", r.stock AS "Үлдэгдэл", r.reserved AS "Нөөцөлсөн",
       r.available AS "Одоо зарагдах", GREATEST(0, r.stock - r.reserved) AS "Зөв нь"
FROM "ProductRound" r JOIN "Product" p ON p.id = r."productId"
WHERE r."closeAt" IS NULL AND r."deletedAt" IS NULL AND r.available <> GREATEST(0, r.stock - r.reserved)
ORDER BY r.status, p.name;
