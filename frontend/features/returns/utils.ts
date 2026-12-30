import type { ReturnProduct } from "@/types";

/** Хамгийн сүүлд болсон буцаалтын өдөр. Сарын эхэнд хараахан болоогүй бол эхнийх нь. */
export function currentPayoutDay(days: string[], today: string): string {
  return [...days].reverse().find((day) => day <= today) ?? days[0] ?? "";
}

/** «5012344417» → «50•• •• 4417»: зэрэгцсэн хүмүүсийн данс андуурагдахгүй, дэлгэцэд бүтнээрээ үлдэхгүй. */
export const maskAccount = (account: string): string => (account.length < 7 ? account : `${account.slice(0, 2)}•• •• ${account.slice(-4)}`);

export type ReturnGroup = { id: string; name: string; qty: number; amount: number; variants: ReturnProduct[] };
/** Нэг барааны сонголтууд нэг мөрөнд. */
export function groupReturns(rows: ReturnProduct[]): ReturnGroup[] {
  const groups = new Map<string, ReturnGroup>();
  for (const row of rows) {
    const id = `${row.productId}:${row.name}`;
    const group = groups.get(id) ?? { id, name: row.name, qty: 0, amount: 0, variants: [] };
    group.qty += row.qty;
    group.amount += row.amount;
    group.variants.push(row);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "mn"));
}
