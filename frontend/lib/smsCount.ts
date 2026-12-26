import type { ArrivalSkipKind, ArrivalSmsPreview } from "@/types";

/** SMS-ийн тоо, дүн: илгээхээс өмнө ба дараа. Бараа ирсэн, лизингийн SMS хоёр хуваалцана. React-гүй, тестлэгдэнэ. */
type Recipient = { customerId?: string; name: string | null; phone: string; segments?: number };

export type SmsCount = { people: number; phones: number; sms: number; repeated: { name: string | null; phone: string; orders: number; sms: number }[] };

/** Захиалга бүрд нэг мессеж явна: хоёр захиалгатай хүнд хоёр SMS очно. Бэлэн загварын үнэ мессежээр, бусад нь SMS-ийн хэсгээр. */
export function countSms(rows: readonly Recipient[], template?: boolean): SmsCount {
  const people = new Map<string, SmsCount["repeated"][number]>();
  for (const row of rows) {
    const key = row.customerId ?? row.phone, own = people.get(key) ?? { name: row.name, phone: row.phone, orders: 0, sms: 0 };
    people.set(key, { ...own, orders: own.orders + 1, sms: own.sms + (template ? 1 : row.segments ?? 1) });
  }
  const all = [...people.values()];
  return { people: all.length, phones: new Set(rows.map((row) => row.phone)).size, sms: all.reduce((sum, row) => sum + row.sms, 0), repeated: all.filter((row) => row.orders > 1).sort((a, b) => b.sms - a.sms) };
}

const SKIP: Record<ArrivalSkipKind, string> = {
  no_phone: "утасгүй", already_sent: "өмнө илгээсэн", waiting: "өмнөх нь явсан эсэх тодорхойгүй", not_arrived: "бараа ирээгүй", handed_over: "бараагаа авсан", closed: "цуцалсан",
};

/** Алгасах хүн, шалтгаан бүрээр. Нэг хүний хоёр захиалга нэг хүн. */
export function countSkipped(rows: ArrivalSmsPreview["skipped"]): { people: number; reasons: { label: string; people: number }[] } {
  const who = (row: ArrivalSmsPreview["skipped"][number]) => row.customerId ?? row.orderId;
  const kinds = new Map<string, Set<string>>();
  for (const row of rows) {
    const label = (row.kind && SKIP[row.kind]) ?? row.reason.toLocaleLowerCase("mn");
    kinds.set(label, (kinds.get(label) ?? new Set()).add(who(row)));
  }
  return { people: new Set(rows.map(who)).size, reasons: [...kinds].map(([label, ids]) => ({ label, people: ids.size })).sort((a, b) => b.people - a.people) };
}

/** Үнэ мэдэгдэхгүй бол дүн зохиохгүй. */
export const smsCost = (count: number, priceEach: number | null | undefined): number | null => (priceEach ? count * priceEach : null);

/** `left` — огт оролдоогүй. `spent` — үнэ нь мэдэгдэхгүй бол null. */
export type SmsOutcome = { sent: number; failed: number; unknown: number; left: number; spent: number | null };
type Reply = { pending?: number; delivered?: number; unknown?: number; unsent?: number; skipped?: number; spent?: number | null; failed: readonly unknown[] };

/** Хэсэг бүрийн хариу → нэг дүн. `lost` — хариу нь ирээгүй хэсгийн хүн: явсан эсэх тодорхойгүй. */
export function outcomeOf(replies: readonly Reply[], total: number, lost = 0): SmsOutcome {
  const sum = (of: (reply: Reply) => number) => replies.reduce((all, reply) => all + of(reply), 0);
  const sent = sum((reply) => (reply.pending ?? 0) + (reply.delivered ?? 0)), failed = sum((reply) => reply.failed.length), unknown = sum((reply) => reply.unknown ?? 0) + lost;
  const skipped = sum((reply) => reply.skipped ?? 0);
  return { sent, failed, unknown, left: Math.max(0, total - sent - failed - unknown - skipped), spent: replies.some((reply) => reply.spent == null) ? null : sum((reply) => reply.spent!) };
}
