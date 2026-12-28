import type { GoodsPart, GoodsState } from "@/types";

/** Барааны явц: сервер ширхэг бүрийн төлөвийг бодно (`modules/orders/state.ts`), энд зөвхөн зурна. */
export const STATE_STEPS = ["Төлөөгүй", "Захиалсан", "Замд", "Ирсэн", "Олгосон"];
const AT: Record<GoodsState, number> = { CANCELLED: -1, UNPAID: 0, ORDERED: 1, ON_THE_WAY: 2, ARRIVED: 3, TAKEN: 4 };

/** Хамгийн хоцорсон ширхэг хаана явна: хэсэгчлэн ирснийг бүтэн ирсэн мэт харуулахгүй. */
export const stepOf = (states: readonly GoodsPart[]): number => (states.length === 0 ? 0 : Math.min(...states.map((part) => AT[part.state])));
