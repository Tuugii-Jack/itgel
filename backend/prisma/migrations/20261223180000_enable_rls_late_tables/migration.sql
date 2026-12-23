-- 20260919010000-ийн дараа үүссэн хоёр хүснэгтэд RLS дутуу байсан: Supabase-ийн нийтийн API-аар уншигдах боломжтой.
-- Policy нэмэхгүй (бүгдийг хориглоно). Манай API хүснэгтийн эзнээр холбогддог тул хэвээр ажиллана.
-- Аль хэдийн асаалттай бол юу ч өөрчлөхгүй.
ALTER TABLE "BatchArrivalNote" ENABLE ROW LEVEL SECURITY;

ALTER TABLE "ActorIdempotency" ENABLE ROW LEVEL SECURITY;
