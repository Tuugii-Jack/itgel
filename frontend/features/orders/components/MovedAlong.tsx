import { Notice } from "@/components/ui";
import type { PublicOrder } from "@/types";

/** Захиалга нэг хүргэлтийн хаягтай: шинэ хаяг бичвэл бэлдэж байгаа, гараагүй бараа нь ч тийш очно. Баталгаажуулахаас өмнө хэлнэ. */
export function MovedAlong({ order, place }: { order?: Pick<PublicOrder, "deliveries">; place: { district: string | null; khoroo: string; address: string } }) {
  const waiting = order?.deliveries?.find((row) => row.stage === "chosen");
  if (!waiting || (waiting.district === place.district && (waiting.khoroo ?? "") === place.khoroo.trim() && (waiting.addressText ?? "") === place.address.trim())) return null;
  return <Notice tone="warn" title="Бэлдэж байгаа бараа ч энэ хаягаар очно">{waiting.items.map((item) => item.name).join(", ")}</Notice>;
}
