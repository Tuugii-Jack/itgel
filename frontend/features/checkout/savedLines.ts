import type { CartLine } from "@/lib/cart";
import { sameCartLine } from "@/lib/cartParse";
import type { SavedCartLine } from "@/types";

/**
 * Сагсны нэг мөр хоёр газраас: `own` — энэ хөтчид нэмсэн ширхэг, `saved` — захиалгаас буцаж серверт үлдсэн (төхөөрөмж бүрт ижил).
 * Ижил бараа, ижил сонголт бол нэг мөр болж нийлнэ. React-гүй, тестлэгдэнэ.
 */
export type ShownLine = CartLine & { own: number; saved: { id: string; qty: number } | null };

const lineOf = ({ id, qty, available, noCombo, priceWas, ...line }: SavedCartLine): ShownLine => ({
  ...line, qty, own: 0, saved: { id, qty }, unavailable: !available, noCombo, ...(priceWas !== null && { priceWas }),
});

export function mergeSaved(local: readonly CartLine[], saved: readonly SavedCartLine[]): ShownLine[] {
  const rest = saved.map(lineOf);
  const shown = local.map((line): ShownLine => {
    const i = rest.findIndex((row) => sameCartLine(row, line));
    if (i < 0) return { ...line, own: line.qty, saved: null };
    // Үнэ, үлдэгдэл нь серверээс дөнгөж ирсэн.
    const [row] = rest.splice(i, 1);
    return { ...row!, priceWas: line.priceWas ?? row!.priceWas, own: line.qty, qty: line.qty + row!.qty };
  });
  return [...shown, ...rest];
}

/** Нийт тоог `qty` болгоход хаана нь өөрчлөх вэ. Нэмэхэд хөтчид, хасахад эхлээд хөтчийнхөөс. `saved: null` — сервер рүү хүсэлт хэрэггүй. */
export function splitQty(line: ShownLine, qty: number): { own: number; saved: number | null } {
  const kept = line.saved?.qty ?? 0;
  if (!line.saved || qty >= kept) return { own: qty - kept, saved: null };
  return { own: 0, saved: Math.max(0, qty) };
}

/** Захиалга нь хаагдсан, хослол нь байхгүй болсон: сагсандаа тайлбартай үлдэнэ, дүнд орохгүй, захиалагдахгүй. */
export const isSkipped = (line: CartLine): boolean => Boolean(line.unavailable && (line.type === "order" || line.noCombo));
