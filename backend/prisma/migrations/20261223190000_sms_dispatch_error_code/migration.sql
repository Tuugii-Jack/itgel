-- verify.mn-ийн алдааг ялгаж хадгална (INSUFFICIENT_BALANCE, BRAND_PENDING г.м). Хуучин мөрд NULL.
ALTER TABLE "SmsDispatch" ADD COLUMN "errorCode" TEXT;
