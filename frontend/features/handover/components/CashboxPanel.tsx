"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Panel } from "@/components/admin/shared";
import { Empty, ErrorNote, LinkPending, Skeleton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { customerNameLabel, dayLabel, money, recentLabel } from "@/lib/format";
import { noonOf } from "@/lib/month";
import type { Cashbox, CashboxSum } from "@/types";

const LABEL: Record<CashboxSum["method"], string> = { CARD: "Карт", CASH: "Бэлэн", BANK_TRANSFER: "Данс", QPAY: "QPay", OTHER: "Бусад", LEASING: "Лизинг" };
const seen = (sum: CashboxSum) => sum.count + sum.refundCount > 0;
const total = (sums: CashboxSum[]) => sums.reduce((all, sum) => all + sum.amount - sum.refundAmount, 0);

/** «Өнөөдрийн касс»: төлбөрийн бүртгэлийн харагдац, өөрөө мөнгө нэмдэггүй. Ажилтан зөвхөн өөрийн бүртгэснийг харна. */
export function CashboxPanel() {
  const [box, setBox] = useState<Cashbox | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    setError(null);
    try {
      const next = await adminApi.cashbox();
      if (current === request.current) setBox(next);
    } catch (e) {
      if (current === request.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, []);
  useEffect(() => {
    const requests = request, cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [load]);

  if (error) return <ErrorNote onRetry={load}>{error}</ErrorNote>;
  if (!box) return <div aria-hidden className="flex flex-col gap-3"><Skeleton className="h-[120px] rounded-[14px]" /><Skeleton className="h-[260px] rounded-[14px]" /></div>;
  return (
    <div className="flex flex-col gap-3.5 lg:gap-5">
      <Panel className="px-4 py-4 lg:px-6 lg:py-5">
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h2 className="tnum m-0 text-[18px] font-bold text-secondary">{dayLabel(noonOf(box.date))}</h2>
          <span className="text-[15px] text-ink-2">{box.own ? "Таны бүртгэсэн төлбөр" : "Дэлгүүрт орсон бүх төлбөр"}</span>
        </div>
        <dl className="m-0 mt-3.5 grid grid-cols-2 gap-x-6 gap-y-4 lg:grid-cols-4">
          {box.methods.map((sum) => (
            <div key={sum.method} data-method={sum.method}>
              <dt className="tnum text-[15px] text-ink-2">{LABEL[sum.method]}, {sum.count} удаа</dt>
              <dd className="tnum m-0 text-[22px] leading-tight font-bold lg:text-[26px]">{money(sum.amount)}</dd>
              {sum.refundCount > 0 && <dd className="tnum m-0 text-[15px] font-semibold text-danger">Буцаасан {money(sum.refundAmount)}</dd>}
            </div>
          ))}
        </dl>
        <div className="mt-4 flex items-baseline justify-between gap-3 border-t border-line pt-3.5"><span className="text-[16px] font-semibold">Нийт{box.methods.some((sum) => sum.refundCount > 0) && ", буцаалтыг хассан"}</span><strong className="tnum text-[24px]">{money(total(box.methods))}</strong></div>
      </Panel>
      {box.people.length > 0 && (
        <Panel className="overflow-clip">
          <h2 className="m-0 px-4 pt-4 pb-3 text-[18px] font-bold text-secondary lg:px-6">Хэн бүртгэсэн</h2>
          <ul className="m-0 list-none p-0">
            {box.people.map((person) => (
              <li key={person.name} className="border-t border-line px-4 py-3 text-[15px] lg:flex lg:items-baseline lg:justify-between lg:gap-6 lg:px-6">
                <strong className="block text-[16px] wrap-anywhere">{person.name}</strong>
                <span className="tnum text-ink-2">{person.methods.filter(seen).map((sum) => `${LABEL[sum.method]} ${money(sum.amount - sum.refundAmount)}`).join(", ")}</span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <Panel className="overflow-clip">
        <h2 className="m-0 px-4 pt-4 pb-3 text-[18px] font-bold text-secondary lg:px-6">Карт, бэлэн, данс</h2>
        {box.rows.length === 0 ? <Empty>Өнөөдөр бүртгэсэн төлбөр алга.</Empty> : (
          <ul className="m-0 list-none p-0">
            {box.rows.map((row) => (
              <li key={row.id} className="border-t border-line">
                <Link href={`/workspace/shop?order=${row.orderId}`} prefetch={false} className="press relative flex items-center justify-between gap-3 px-4 py-3 text-ink no-underline active:bg-primary-soft lg:px-6">
                  <span className="tnum min-w-0"><strong className="block text-[16px] wrap-anywhere">{customerNameLabel(row.name)}</strong><span className="block text-[15px] wrap-anywhere text-ink-2">{[row.title, recentLabel(row.at), !box.own && row.by].filter(Boolean).join(", ")}</span></span>
                  <span className="shrink-0 text-right"><strong className={`tnum block text-[17px] ${row.corrected ? "text-ink-2 line-through" : row.kind === "REFUND" ? "text-danger" : ""}`}>{row.kind === "REFUND" ? "−" : ""}{money(row.amount)}</strong><span className="text-[15px] text-ink-2">{LABEL[row.method]}{row.kind === "REFUND" && ", буцаалт"}{row.corrected && ", буруу бүртгэсэн"}</span></span>
                  <LinkPending />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
