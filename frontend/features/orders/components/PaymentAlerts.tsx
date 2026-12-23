"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { PageHead } from "@/components/admin/shared";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { Button, Card, Empty, ErrorNote, Field, Skeleton, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { dayLabel, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { PaymentAlert, PaymentAlertAction } from "@/types";

const ACTIONS: Record<PaymentAlertAction, { label: string; done: string; explain: string; noteLabel: string }> = {
  RESTORE: {
    label: "Захиалгыг сэргээх",
    done: "Захиалга сэргэлээ.",
    explain: "Захиалга цуцлахаас өмнөх төлөвтөө буцаж, бэлэн барааны үлдэгдэл хасагдана. Үлдэгдэл хүрэлцэхгүй бол сэргэхгүй.",
    noteLabel: "Тайлбар (заавал биш)",
  },
  REFUND: {
    label: "Мөнгө буцаасан",
    done: "Буцаалт дэвтэрт бүртгэгдлээ.",
    explain: "Систем мөнгө шилжүүлэхгүй. Эхлээд банк эсвэл QPay-ээр өөрөө буцаасны дараа энд бүртгэнэ.",
    noteLabel: "Хаанаас, яаж буцаасан (заавал биш)",
  },
  CLOSE: {
    label: "Хаах",
    done: "Анхааруулга хаагдлаа.",
    explain: "Захиалга, төлбөрийн бүртгэл өөрчлөгдөхгүй. Яагаад хаасан нь түүхэнд үлдэнэ.",
    noteLabel: "Тайлбар",
  },
};

const time = new Intl.DateTimeFormat("mn-MN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Ulaanbaatar" });

export function PaymentAlerts() {
  const toast = useToast();
  const [pageQuery, setPage] = useWorkspaceQuery("page", "1");
  const page = Math.max(1, Number.isSafeInteger(Number(pageQuery)) ? Number(pageQuery) : 1);
  const [rows, setRows] = useState<PaymentAlert[] | null>(null);
  const [meta, setMeta] = useState({ total: 0, pages: 1 });
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<{ alert: PaymentAlert; action: PaymentAlertAction } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const requests = useRef(0);

  const load = useCallback(async () => {
    const request = ++requests.current;
    setError(null);
    try {
      const result = await adminApi.paymentAlerts({ page });
      if (request !== requests.current) return;
      setRows(result.data);
      setMeta({ total: result.meta?.total ?? 0, pages: result.meta?.pages ?? 1 });
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, [page]);

  useEffect(() => {
    const current = requests;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); current.current++; };
  }, [load]);

  const start = (alert: PaymentAlert, action: PaymentAlertAction) => {
    setNote("");
    setDialogError(null);
    setOpen({ alert, action });
  };

  const submit = async () => {
    if (!open || busy) return;
    setBusy(true);
    setDialogError(null);
    try {
      await adminApi.resolvePaymentAlert(open.alert.id, { action: open.action, note: note.trim() || undefined });
      toast.success(ACTIONS[open.action].done);
      setOpen(null);
      await load();
    } catch (e) {
      setDialogError(e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.");
      // Өөр админ түрүүлж шийдсэн байж болно.
      void load();
    } finally {
      setBusy(false);
    }
  };

  const config = open && ACTIONS[open.action];
  return (
    <div>
      <PageHead
        title="Шалгах төлбөр"
        hint="Цуцлагдсан захиалгад орсон мөнгө, тооцооны зөрүү. Систем мөнгийг өөрөө буцаахгүй."
      />
      {error && (
        <div className="mb-4">
          <ErrorNote>{error} <button type="button" className="underline" onClick={() => void load()}>Дахин оролдох</button></ErrorNote>
        </div>
      )}
      {rows === null && !error && <Skeleton className="h-40" />}
      {rows?.length === 0 && <Empty>Шалгах төлбөр алга.</Empty>}
      <div className="flex flex-col gap-3">
        {rows?.map((alert) => (
          <Card key={alert.id} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[14px] font-medium">{alert.label}</div>
                <div className="mt-1 text-[13px] text-ink-2">
                  {alert.order ? `${alert.order.customerName} · ${alert.order.statusLabel}${alert.order.deleted ? ", устгасан жагсаалтад" : ""} · ` : ""}
                  {dayLabel(alert.createdAt)}, {time.format(new Date(alert.createdAt))}
                </div>
                {alert.note && <div className="mt-1 break-words text-[12px] text-muted">{alert.note}</div>}
              </div>
              <div className="flex flex-col items-end gap-2">
                <span className="tnum text-[20px] font-medium">{money(alert.amount)}</span>
                {(alert.order || alert.settlement) && (
                  <Link
                    href={alert.order ? `/workspace/shop?order=${alert.order.id}` : "/workspace/shop/leasing-settlements"}
                    className="tnum inline-flex h-9 items-center gap-2 rounded-lg border border-line px-3 text-[13px] text-ink no-underline"
                  >
                    {alert.order ? alert.order.code : "Лизингийн тооцоо"}
                    <ArrowRight className="h-3 w-3" aria-hidden="true" />
                  </Link>
                )}
              </div>
            </div>
            {alert.actions.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2 border-t border-line pt-3">
                {alert.actions.map((action) => (
                  <Button key={action} size="sm" variant={action === "CLOSE" ? "ghost" : "outline"} onClick={() => start(alert, action)}>
                    {ACTIONS[action].label}
                  </Button>
                ))}
              </div>
            )}
          </Card>
        ))}
      </div>
      {meta.pages > 1 && (
        <div className="mt-3 flex items-center justify-end gap-3">
          <span className="text-[12px] text-muted">{page} / {meta.pages} хуудас</span>
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage(String(page - 1))}>Өмнөх</Button>
          <Button size="sm" variant="outline" disabled={page >= meta.pages} onClick={() => setPage(String(page + 1))}>Дараах</Button>
        </div>
      )}
      <WorkspaceDialog open={open !== null} onClose={() => { if (!busy) setOpen(null); }} title={config?.label ?? ""} className="max-w-[480px]">
        {open && config && (
          <div className="p-5">
            <div className="tnum text-[14px] font-medium">
              {open.alert.order?.code ?? open.alert.label} · {money(open.alert.amount)}
            </div>
            <p className="mt-2 mb-4 text-[13px] text-ink-2">{config.explain}</p>
            <Field label={config.noteLabel}>
              <Textarea value={note} onChange={(value) => setNote(value.slice(0, 300))} rows={3} />
            </Field>
            {dialogError && <div className="mt-3"><ErrorNote>{dialogError}</ErrorNote></div>}
            <div className="mt-5 flex justify-end gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setOpen(null)}>Болих</Button>
              <Button loading={busy} disabled={busy || (open.action === "CLOSE" && !note.trim())} onClick={() => void submit()}>
                {config.label}
              </Button>
            </div>
          </div>
        )}
      </WorkspaceDialog>
    </div>
  );
}
