"use client";

import { useCallback, useEffect, useState } from "react";
import { ExternalLink } from "lucide-react";
import { LowBalance } from "@/components/admin/LowBalance";
import { ErrorNote, Skeleton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { money, monthLabel } from "@/lib/format";
import { VERIFY_CONSOLE } from "@/lib/verifyOrigin";
import type { SmsTally, SmsUsage as Usage } from "@/types";

const Line = ({ name, tally }: { name: string; tally: SmsTally }) => (
  <li className="tnum flex flex-wrap justify-between gap-x-4 border-t border-line py-2.5 text-[16px]"><span>{name}</span><span className="text-ink-2">{tally.sent} SMS, <strong className="text-ink">{money(tally.spent)}</strong></span></li>
);

function Month({ row, title, priceEach }: { row: Usage["months"][number]; title: string; priceEach: number }) {
  const { total } = row;
  return (
    <section aria-label={title} className="min-w-0 rounded-[14px] border border-line p-4">
      <h3 className="m-0 text-[16px] font-semibold text-ink-2">{title}, {monthLabel(row.month)}</h3>
      <p className="tnum mt-1 mb-3 text-[22px] leading-tight font-bold">{total.sent} SMS, <span className="text-secondary">ойролцоогоор {money(total.spent)}</span></p>
      <ul className="m-0 list-none p-0"><Line name="Нэвтрэх код" tally={row.login} /><Line name="Бараа ирсэн" tally={row.arrival} /></ul>
      {total.failed > 0 && <p className="tnum mt-2 mb-0 text-[15px] leading-[1.45] text-ink-2">Яваагүй {total.failed}. Зардалд ороогүй.</p>}
      {total.unknown > 0 && <p className="tnum mt-2 mb-0 text-[15px] leading-[1.45] text-warn">Тодорхойгүй {total.unknown}: явсан бол {money(total.unknown * priceEach)} хүртэл нэмэгдэнэ. Дээрх дүнд ороогүй.</p>}
    </section>
  );
}

/** verify.mn-ээр явсан SMS-ийн тоо, ойролцоо зардал. Үлдэгдлийг манай систем уншиж чадахгүй тул тоо гаргахгүй. */
export function SmsUsage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setUsage(await adminApi.smsUsage());
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "SMS-ийн тоог ачаалж чадсангүй.");
    }
  }, []);
  useEffect(() => deferEffect(() => { void load(); }), [load]);
  return (
    <div className="mb-5 flex flex-col gap-3.5">
      {usage?.lowBalance && <LowBalance />}
      {error && <ErrorNote onRetry={load}>{error}</ErrorNote>}
      {!usage ? !error && <Skeleton className="h-[220px]" /> : (
        <>
          <div className="grid gap-3.5 md:grid-cols-2">{usage.months.map((row, i) => <Month key={row.month} row={row} title={i === 0 ? "Энэ сар" : "Өнгөрсөн сар"} priceEach={usage.priceEach} />)}</div>
          <p className="m-0 text-[15px] leading-[1.5] text-ink-2">verify.mn-ээр явсан SMS. Нэг нь {money(usage.priceEach)}, НӨАТ ороогүй. <a href={VERIFY_CONSOLE} target="_blank" rel="noopener noreferrer" className="-my-2.5 inline-flex min-h-11 items-center gap-1 font-semibold text-secondary underline underline-offset-3">Үлдэгдлээ verify.mn дээрээс харна<ExternalLink className="size-4" aria-hidden /></a></p>
        </>
      )}
    </div>
  );
}
