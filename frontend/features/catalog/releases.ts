import { productClosed } from "@/lib/options";
import { hasStarted } from "@/lib/starting";
import type { AdminProduct, AdminRound } from "@/types";

/** Гаргалтын жагсаалтын хуваарилалт. React-гүй. */
export type ReleaseTab = "open" | "closed" | "archived";
export type ReleaseRow = { product: AdminProduct; round: AdminRound };

export const tabOf = (round: AdminRound, now: Date): ReleaseTab =>
  round.status === "ARCHIVED" ? "archived" : round.status === "SOLD_OUT" || productClosed(round, now) ? "closed" : "open";

/** Шинэ гаргалт эхэнд. */
export const releaseRows = (products: AdminProduct[], ready: boolean): ReleaseRow[] =>
  products.flatMap((product) => product.rounds.filter((round) => (round.closeAt === null) === ready).map((round) => ({ product, round })))
    .sort((a, b) => Date.parse(b.round.createdAt) - Date.parse(a.round.createdAt));

/** Дууссан, эсвэл захиалга орсон гаргалтыг архивлана. Бэлэн бараа дуусмагц ч болно. */
export const canArchive = (round: AdminRound, ready: boolean, now: Date): boolean => {
  const tab = tabOf(round, now);
  return tab !== "archived" && (tab === "closed" || round.orderedQty > 0 || (ready && round.stock === 0 && round.status === "ACTIVE"));
};

/** Захиалга нь хараахан эхлээгүй, цаг нь тавигдсан. */
export const waits = (round: AdminRound, now: Date): boolean => Boolean(round.startAt && !hasStarted(round.startAt, now.getTime()));
/** Эхлэх цагийг нь тавьж болно: нэг ч захиалга ороогүй. Сервер мөн шалгана. */
export const canDelay = (round: AdminRound): boolean => round.orderedQty === 0 && !round.unpaidQty;
/** «Одоо эхлэх» юм өөрчилнө: эхлээгүй, эсвэл дэлгүүрт гараагүй. */
export const canStartNow = (round: AdminRound, now: Date): boolean => round.status !== "ACTIVE" || waits(round, now);
/** Сервер нэг удаад ийм олон гаргалтыг эхлүүлнэ. */
export const MAX_START = 200;

/** Дараагийн хаагдах, эхлэх хүртэлх миллисекунд: тэр мөчид л мөрүүд дахин хуваарилагдана. Байхгүй бол null. */
export function untilNextClose(rows: ReleaseRow[], now: number): number | null {
  const left = rows.flatMap(({ round }) => [round.closeAt, round.startAt].map((at) => (at ? Date.parse(at) - now : 0))).filter((ms) => ms > 0);
  return left.length > 0 ? Math.min(...left) : null;
}

const HOUR = 3_600_000, DAY = 24 * HOUR;
export const SOON_MS = DAY;
/** «6 цагийн дараа», «7 өдрийн дараа». */
export function closesIn(closeAt: string, now = Date.now()): string {
  const ms = Date.parse(closeAt) - now;
  if (ms <= 0) return "Хаагдсан";
  if (ms >= DAY) return `${Math.floor(ms / DAY)} өдрийн дараа`;
  return ms >= HOUR ? `${Math.floor(ms / HOUR)} цагийн дараа` : `${Math.max(1, Math.floor(ms / 60_000))} минутын дараа`;
}
export const closesSoon = (closeAt: string): boolean => Date.parse(closeAt) - Date.now() < SOON_MS;
