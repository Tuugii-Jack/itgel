import type { Tone } from "@/components/ui";
import { rangeLabel } from "@/lib/format";
import type { AdminBatch, BatchProgress, BatchStage } from "@/types";

/** Серверийн бодит гурван шат. Хуучин багцад үлдсэн эхний шатууд «Зам дээр»-ээс өмнөх гэж тооцогдоно. */
export const STAGES: BatchStage[] = ["IN_TRANSIT", "AT_WAREHOUSE", "DONE"];

/** Бараа нь агуулахад орсон: «Бараа ирлээ» SMS энэ шатнаас л явна. Сервер ч бусад шатанд татгалзана. */
export const smsStage = (stage: BatchStage): boolean => stage === "AT_WAREHOUSE" || stage === "DONE";

export const PROGRESS_TEXT: Record<BatchProgress, string> = { in_transit: "Замд яваа", partial: "Дутуу ирсэн", complete: "Бүрэн ирсэн", mismatch: "Зөрүүтэй" };
const PROGRESS_TONE: Record<BatchProgress, Tone> = { in_transit: "info", partial: "warn", complete: "ok", mismatch: "danger" };

type Counts = Pick<AdminBatch, "progress" | "linkedQty" | "arrivedQty" | "remainingQty" | "unlinkedQty" | "stage">;

/** Багц одоо ямар байгааг нэг үгээр: хамгийн түрүүнд засах ёстой зүйл нь. */
export function progressLine(batch: Counts): { text: string; tone: Tone } {
  const progress = batch.progress ?? "in_transit";
  if (progress === "mismatch") return { text: `Зөрүүтэй${(batch.unlinkedQty ?? 0) > 0 ? `, ${batch.unlinkedQty} ш холбоогүй` : ""}`, tone: "danger" };
  if (progress === "partial") return { text: `${batch.remainingQty ?? 0} ш дутуу`, tone: "warn" };
  return { text: PROGRESS_TEXT[progress], tone: PROGRESS_TONE[progress] };
}

/** Барааг нь захиалсан ч багцад ороогүй ширхэг: барааны үнэ бүрэн төлөгдөөгүй захиалгыг сервер багцад оруулдаггүй. */
export const unpaidQty = (batch: Pick<AdminBatch, "linkedQty"> & { products: { orderedQty: number }[] }): number => Math.max(0, batch.products.reduce((sum, product) => sum + product.orderedQty, 0) - (batch.linkedQty ?? 0));

/** Ирэх хугацаа. Агуулахад орсон өдрийг сервер өгдөггүй тул зохиохгүй. */
export const etaText = (batch: Pick<AdminBatch, "stage" | "etaFrom" | "etaTo">): string => (batch.stage === "IN_TRANSIT" && batch.etaFrom && batch.etaTo ? `${rangeLabel(batch.etaFrom, batch.etaTo)}-нд ирнэ` : "");
