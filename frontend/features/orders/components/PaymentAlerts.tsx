"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PageHead, Pager } from "@/components/admin/shared";
import { Button, buttonClass, Empty, ErrorNote, Field, LinkPending, Skeleton, Stale, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { money, recentLabel } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { rememberCounts } from "@/lib/workspaceCounts";
import type { PaymentAlert, PaymentAlertAction } from "@/types";

const ACTIONS: Record<PaymentAlertAction, { label: string; question: string; yes: string; busy: string; done: string; explain: string; noteLabel: string }> = {
  RESTORE: {
    label: "Захиалгыг сэргээх",
    question: "Захиалгыг сэргээх үү?",
    yes: "Тийм, сэргээх",
    busy: "Сэргээж байна…",
    done: "Захиалга сэргэлээ.",
    explain: "Захиалга цуцлахаас өмнөх төлөвтөө буцаж, бэлэн барааны үлдэгдэл хасагдана. Үлдэгдэл хүрэлцэхгүй бол сэргэхгүй.",
    noteLabel: "Тайлбар (заавал биш)",
  },
  REFUND: {
    label: "Мөнгө буцаасан",
    question: "Мөнгийг нь буцаасан уу?",
    yes: "Тийм, бүртгэх",
    busy: "Бүртгэж байна…",
    done: "Буцаалт дэвтэрт бүртгэгдлээ.",
    explain: "Систем мөнгө шилжүүлэхгүй. Эхлээд банк эсвэл QPay-ээр өөрөө буцаасны дараа энд бүртгэнэ.",
    noteLabel: "Хаанаас, яаж буцаасан (заавал биш)",
  },
  CLOSE: {
    label: "Хаах",
    question: "Анхааруулгыг хаах уу?",
    yes: "Хаах",
    busy: "Хааж байна…",
    done: "Анхааруулга хаагдлаа.",
    explain: "Захиалга, төлбөрийн бүртгэл өөрчлөгдөхгүй. Яагаад хаасан нь түүхэнд үлдэнэ.",
    noteLabel: "Тайлбар",
  },
};

/** `embedded` — «Өнөөдрийн ажил» дотор. Хуудасны дугаар нь тэнд URL-ийн `page`-тэй давхцахгүй. */
export function PaymentAlerts({ embedded, onChanged }: { embedded?: boolean; onChanged?: () => void }) {
  const [pageQuery, setPage] = useWorkspaceQuery("page", "1");
  const page = Math.max(1, Number.isSafeInteger(Number(pageQuery)) ? Number(pageQuery) : 1);
  const [rows, setRows] = useState<PaymentAlert[] | null>(null);
  const [meta, setMeta] = useState({ total: 0, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);

  const load = useCallback(async () => {
    const request = ++requests.current;
    setError(null);
    setLoading(true);
    try {
      const result = await adminApi.paymentAlerts({ page });
      if (request !== requests.current) return;
      setRows(result.data);
      setMeta({ total: result.meta?.total ?? 0, pages: result.meta?.pages ?? 1 });
      rememberCounts({ alerts: result.meta?.total ?? 0 });
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [page]);

  useEffect(() => {
    const current = requests;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); current.current++; };
  }, [load]);

  const card = embedded ? "border-t border-line px-4 py-5 first:border-t-0 lg:px-6" : "rounded-[14px] border border-line bg-bg px-4 py-5 lg:px-6";
  return (
    <div>
      {!embedded && <PageHead title="Шалгах төлбөр" back={{ label: "Өнөөдрийн ажил", href: "/workspace/shop/today", phone: true }} hint={<>Цуцлагдсан захиалгад орсон, илүү төлсөн, бүртгэгдээгүй мөнгө, тооцооны зөрүү. Систем мөнгийг өөрөө буцаахгүй.{meta.total > 0 && <span className="tnum block font-semibold text-ink">Шийдээгүй {meta.total}</span>}</>} />}
      {error && <div className={embedded ? "p-4" : "mb-4"}><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      {rows === null && !error && <div className={embedded ? "p-4" : "flex flex-col gap-3"}><Skeleton className="h-44" />{!embedded && <Skeleton className="h-44" />}</div>}
      {rows?.length === 0 && <Empty>Шалгах төлбөр алга.</Empty>}
      <Stale busy={loading && rows !== null}>
        <div className={embedded ? "" : "flex flex-col gap-3 lg:gap-5"}>
          {rows?.map((alert) => <AlertCard key={alert.id} alert={alert} className={card} onResolved={async () => { await load(); onChanged?.(); }} onConflict={load} />)}
        </div>
      </Stale>
      <div className={embedded ? "px-4 pb-4" : ""}><Pager page={page} pages={meta.pages} onPage={(next) => setPage(String(next))} busy={loading} /></div>
    </div>
  );
}

function AlertCard({ alert, className, onResolved, onConflict }: { alert: PaymentAlert; className: string; onResolved: () => Promise<void>; onConflict: () => Promise<void> }) {
  const toast = useToast();
  const [ask, setAsk] = useState<PaymentAlertAction | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  // Үйлдэл явж байхад «Үгүй» гэвэл асуулт хаагдаад, үйлдэл нь хийгдчихнэ.
  const [running, setRunning] = useState(false);
  const config = ask && ACTIONS[ask];

  const submit = async () => {
    if (!ask) return;
    setError(null);
    setRunning(true);
    try {
      await adminApi.resolvePaymentAlert(alert.id, { action: ask, note: note.trim() || undefined });
      toast.success(ACTIONS[ask].done);
      await onResolved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.");
      // Өөр админ түрүүлж шийдсэн байж болно. Бичсэн тайлбар хэвээр.
      void onConflict();
    } finally {
      setRunning(false);
    }
  };

  return (
    <article aria-label={alert.label} className={className}>
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-60">
          <h3 className="m-0 text-[17px] leading-[1.35] font-bold lg:text-[18px]">{alert.label}</h3>
          <div className="mt-1 text-[15px] leading-[1.55] text-ink-2 lg:text-[16px]">
            {alert.order ? <><Link href={`/workspace/shop?order=${alert.order.id}`} prefetch={false} className="tnum relative -my-3 inline-block py-3 font-semibold text-secondary underline underline-offset-3">{alert.order.customerName}<LinkPending /></Link>, {alert.order.title}, {alert.order.statusLabel.toLowerCase()}{alert.order.deleted ? ", устсан жагсаалтад" : ""}</>
              : alert.settlement && <Link href="/workspace/shop/leasing-settlements" prefetch={false} className="relative font-semibold text-secondary underline underline-offset-3">Лизингийн тооцоо<LinkPending /></Link>}
            <div>{recentLabel(alert.createdAt)}{alert.note ? `. ${alert.note}` : ""}</div>
          </div>
        </div>
        <span className="tnum text-[27px] leading-tight font-extrabold tracking-[-0.03em] text-danger">{money(alert.amount)}</span>
      </div>
      {config ? (
        <form
          className={`mt-4 rounded-[14px] border p-4 ${ask === "REFUND" ? "border-line bg-danger-bg" : "border-primary-muted bg-primary-soft"}`}
          onSubmit={(event) => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>("[data-yes]")?.click(); }}
          onKeyDown={(event) => { if (event.key === "Escape" && !running) setAsk(null); }}
        >
          <div className="text-[17px] font-semibold">{config.question}</div>
          <p className="mt-1 mb-3 text-[15px] leading-[1.5] text-ink-2">{config.explain}</p>
          <Field label={config.noteLabel}><Textarea value={note} onChange={(value) => setNote(value.slice(0, 300))} rows={2} /></Field>
          {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button data-yes="" variant={ask === "REFUND" ? "danger" : "primary"} busyText={config.busy} disabled={ask === "CLOSE" && !note.trim()} onClick={submit}>{config.yes}</Button>
            <Button variant="outline" disabled={running} onClick={() => { setAsk(null); setError(null); }}>Үгүй</Button>
          </div>
        </form>
      ) : (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          {!alert.actions.includes("RESTORE") && alert.order && <Link href={`/workspace/shop?order=${alert.order.id}`} prefetch={false} className={buttonClass({ variant: "outline", size: "sm" })}>Захиалга нээх<LinkPending /></Link>}
          {alert.actions.map((action) => (
            <Button key={action} size="sm" variant={action === "RESTORE" ? "primary" : action === "CLOSE" ? "ghost" : "outline"} onClick={() => { setError(null); setAsk(action); }}>{ACTIONS[action].label}</Button>
          ))}
        </div>
      )}
    </article>
  );
}
