-- Хэрэглэгч өөрөө 144773 руу мессеж явуулж нэвтрэх оролдлого (verify.mn session).
CREATE TABLE "PhoneVerification" (
    "id" TEXT NOT NULL,
    "sessionId" TEXT,
    "phone" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "customerId" TEXT,
    "browserHash" TEXT NOT NULL,
    "ip" TEXT,
    "errorCode" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PhoneVerification_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PhoneVerification_sessionId_key" ON "PhoneVerification"("sessionId");
CREATE INDEX "PhoneVerification_phone_createdAt_idx" ON "PhoneVerification"("phone", "createdAt");
CREATE INDEX "PhoneVerification_ip_createdAt_idx" ON "PhoneVerification"("ip", "createdAt");
CREATE INDEX "PhoneVerification_createdAt_idx" ON "PhoneVerification"("createdAt");

ALTER TABLE "PhoneVerification" ADD CONSTRAINT "PhoneVerification_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PhoneVerification" ENABLE ROW LEVEL SECURITY;
