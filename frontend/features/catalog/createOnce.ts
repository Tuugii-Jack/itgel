import { adminApi } from "@/lib/api";
import { orderReplyLost } from "@/lib/orderAttempt";
import type { AdminProduct } from "@/types";

/**
 * Шинэ бараа, гаргалт үүсгэх хүсэлтэд давхардлын түлхүүр байхгүй. Хариу нь тасарсан бол дахин илгээхээс өмнө сервер дээр
 * үүссэн эсэхийг шалгана: эс тэгвэл нэг бараа дэлгүүрт хоёр гарна. Хэвийн үед нэмэлт хүсэлт байхгүй.
 */
export { orderReplyLost as replyLost };
export const REPLY_LOST = "Хариу ирсэнгүй. Дахин дарахад давхар үүсэхгүй.";

type RoundBody = NonNullable<Parameters<typeof adminApi.createRound>[1]>;

/** `uncertain` — өмнөх оролдлогын хариу ирээгүй. */
export async function createRoundOnce(product: AdminProduct, body: RoundBody, uncertain: boolean): Promise<"made" | "found" | { other: number }> {
  if (uncertain) {
    const known = new Set(product.rounds.map((round) => round.id));
    const fresh = (await adminApi.product(product.id)).rounds.filter((round) => !known.has(round.id));
    if (fresh.some((round) => round.sellPrice === body.sellPrice && round.closeAt === body.closeAt && (round.startAt ?? null) === (body.startAt ?? null))) return "found";
    if (fresh.length > 0) return { other: fresh[0]!.roundNo };
  }
  await adminApi.createRound(product.id, body);
  return "made";
}

/** Утас, компьютерийн цаг серверийнхээс зөрж болно. */
export const CLOCK_SLACK_MS = 10 * 60_000;

/** `since` — хариу нь ирээгүй анхны оролдлогын цаг, эсвэл null. */
export async function createProductOnce(body: { name: string }, since: number | null): Promise<{ product: AdminProduct; found: boolean }> {
  if (since !== null) {
    const { data } = await adminApi.products({ q: body.name, view: "templates", page: 1, pageSize: 100 });
    const made = data.find((row) => row.name === body.name && row.roundCount === 0 && Date.parse(row.createdAt) >= since - CLOCK_SLACK_MS);
    if (made) return { product: made, found: true };
  }
  return { product: await adminApi.createProduct(body), found: false };
}
