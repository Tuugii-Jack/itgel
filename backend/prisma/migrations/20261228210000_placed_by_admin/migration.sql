-- Бүтэн төлөгдөөгүй захиалгыг ADMIN «Захиалсан»-д оруулсныг тэмдэглэнэ. Зөвхөн нэмнэ, өмнөх мөр, өмнөх код хэвээр ажиллана.
ALTER TABLE "Order" ADD COLUMN "placedByAdminAt" TIMESTAMP(3), ADD COLUMN "placedByAdmin" TEXT;
