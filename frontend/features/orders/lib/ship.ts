import type { OrdersByProductRow, SeenRound, ShipChange } from "@/types";

/** «Замд болгох»-ын дүрэм, бичвэр. React-гүй, тестлэгдэнэ. Хүсэлт нь хэвлэсэн, сонгосон агшны энэ тоогоор явна. */
export type ShipRow = Pick<OrdersByProductRow, "roundId" | "name" | "qty" | "byVariant" | "state">;

const WHY: Record<Exclude<OrdersByProductRow["state"], "waiting">, string> = { open: "захиалга авч байгаа", transit: "аль хэдийн замд", ready: "бэлэн бараа", arrived: "бүрэн ирсэн" };
/** Замд болгож болох нь, болохгүй нь шалтгаантайгаа. */
export function splitRows<T extends ShipRow>(rows: readonly T[]): { ready: T[]; blocked: { name: string; reason: string }[] } {
  return { ready: rows.filter((row) => row.state === "waiting"), blocked: rows.flatMap((row) => (row.state === "waiting" ? [] : [{ name: row.name, reason: WHY[row.state] }])) };
}
/** «Модон ор, Сандал: захиалга авч байгаа» — шалтгаанаар нь бүлэглэнэ. */
export function blockedText(blocked: readonly { name: string; reason: string }[]): string[] {
  const by = new Map<string, string[]>();
  for (const { name, reason } of blocked) by.set(reason, [...(by.get(reason) ?? []), name]);
  return [...by].map(([reason, names]) => `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` болон ${names.length - 5} бараа` : ""}: ${reason}`);
}
export const piecesOf = (rows: readonly Pick<ShipRow, "qty">[]): number => rows.reduce((sum, row) => sum + row.qty, 0);

export const seenRounds = (rows: readonly ShipRow[]): SeenRound[] =>
  rows.map((row) => ({ roundId: row.roundId, qty: row.qty, variants: row.byVariant.map(({ selections, qty }) => ({ selections, qty })) }));

/** «Модон ор, 160 см: 2 байсан, одоо 3» */
export const changeLine = ({ name, label, seen, now }: ShipChange): string => `${[name, label].filter(Boolean).join(", ")}: ${seen} ш байсан, одоо ${now} ш`;
