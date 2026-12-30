import { productClosed } from "@/lib/options";
import type { AdminProduct, AdminRound, ProductStatus } from "@/types";

/** Дэлгүүрт харагдах нэгж: гаргалт, эцэг бараагаа дагуулсан. */
export type ShelfItem = { round: AdminRound; product: AdminProduct };

/** Хэрэглэгчид харагддаг төлвүүд: backend/src/routes/public/products.ts. */
const PUBLIC: readonly ProductStatus[] = ["ACTIVE", "CLOSED", "SOLD_OUT"];

/** Хугацаа нь дууссан, эсвэл зарагдаж дууссан: дахин нээхгүй, шинээр гаргана. */
export const isExpired = (round: AdminRound) => productClosed(round) || round.status === "SOLD_OUT";
/** Яг одоо дэлгүүрт харагдаж байгаа эсэх. Хугацаа нь дууссан захиалгын барааг дэлгүүр өөрөө нуудаг. */
export const isLive = (round: AdminRound, waiting = false) => PUBLIC.includes(round.status) && !productClosed(round) && (!waiting || Boolean(round.showBeforeStart));
/** Чагтаар шууд гаргаж болох нуусан бараа. */
export const isHidden = (round: AdminRound) => !isExpired(round) && round.status !== "ACTIVE";

/** Нэг гаргалт — нэг карт. Идэвхтэй гаргалттай барааны хуучин гаргалт дэлгүүрт гардаггүй тул эндээс ч хасна. */
export function shelfOf(products: AdminProduct[], category: string): ShelfItem[] {
  return products
    .filter((product) => !category || product.categoryId === category)
    .flatMap((product) => {
      const active = product.rounds.some((round) => round.status === "ACTIVE");
      return product.rounds.filter((round) => !active || round.status === "ACTIVE").map((round) => ({ round, product }));
    })
    .sort((a, b) => Date.parse(b.round.createdAt) - Date.parse(a.round.createdAt));
}
