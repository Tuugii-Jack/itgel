"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Printer } from "lucide-react";
import { PageHead, Panel, ProductStatusBadge } from "@/components/admin/shared";
import { Button, ErrorNote, Skeleton } from "@/components/ui";
import { ProductOrderExport, type ExportMode } from "@/features/orders/components/ProductOrderExport";
import { RoundBuyerList } from "@/features/orders/components/RoundBuyerList";
import { roundBuyerCounts } from "@/features/orders/productOrderView";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { closeHint, DEFAULT_PRODUCT_PRINT, downloadProductOrdersExcel, printProductOrders, productExcelFilename, roundOrdersToPrintProduct } from "@/lib/printing/roundPrint";
import type { RoundOrders } from "@/types";

/**
 * «Энэ барааг хэн хэн авсан бэ». Дээр нь нийлүүлэгч рүү захиалах тоо, доор нь худалдан авагч бүр. `initial` — дуудагч
 * аль хэдийн татсан бол дахин татахгүй.
 */
export function RoundBuyers({ roundId, initial, backLabel = "Буцах", onClose, onOpenOrder }: {
  roundId: string;
  initial?: RoundOrders;
  backLabel?: string;
  onClose: () => void;
  /** Захиалгын дэлгэрэнгүй рүү үсрэх. */
  onOpenOrder?: (orderId: string) => void;
}) {
  const [loaded, setLoaded] = useState<{ id: string; data: RoundOrders } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<ExportMode | null>(null);
  const [options, setOptions] = useState(DEFAULT_PRODUCT_PRINT);
  const [exportError, setExportError] = useState<string | null>(null);
  const requests = useRef(0);
  const data = initial ?? (loaded?.id === roundId ? loaded.data : null);

  const load = useCallback(async () => {
    const request = ++requests.current;
    setError(null);
    try {
      const value = await adminApi.roundOrders(roundId);
      if (request === requests.current) setLoaded({ id: roundId, data: value });
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, [roundId]);
  const known = initial !== undefined;
  useEffect(() => {
    if (known) return;
    const current = requests;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); current.current++; };
  }, [load, known]);

  const back = { label: backLabel, onClick: onClose };
  if (!data) return <><PageHead title="Худалдан авагчид" back={back} />{error ? <ErrorNote onRetry={load}>{error}</ErrorNote> : <div aria-hidden><Skeleton className="mb-4 h-[190px] rounded-[14px]" /><Skeleton className="h-[420px] rounded-[14px]" /></div>}</>;

  const { round, summary, orders } = data;
  const counts = roundBuyerCounts(orders);
  const hint = closeHint({ closed: round.closed ?? round.status === "CLOSED", closeAt: round.closeAt, daysOpen: round.daysOpen ?? null, daysSinceClose: round.daysSinceClose ?? null });
  const runExport = (wanted: ExportMode) => {
    setExportError(null);
    try {
      const products = [roundOrdersToPrintProduct(data)];
      if (wanted === "excel") downloadProductOrdersExcel(products, options, { filename: productExcelFilename(round.name) });
      else printProductOrders(products, options, { title: round.name, countLabel: `${summary.qty} ш`, hint });
    } catch {
      setExportError(wanted === "excel" ? "Excel татаж чадсангүй." : "Хэвлэж чадсангүй.");
    }
  };
  const exporter = (wanted: ExportMode) => <Button size="sm" variant={mode === wanted ? "primary" : "outline"} aria-expanded={mode === wanted} onClick={() => { setExportError(null); setMode(mode === wanted ? null : wanted); }}>{wanted === "print" ? <Printer className="size-[18px]" aria-hidden /> : <Download className="size-[18px]" aria-hidden />}{wanted === "print" ? "Хэвлэх" : "Excel"}</Button>;
  const numbers = [["Худалдан авагч", `${summary.customerCount} хүн`, "text-ink"], ["Захиалга", counts.active, "text-ink"], ["Барааны дүн", money(summary.revenue), "text-ink"], ["Үлдэгдэлтэй", `${counts.unpaid} захиалга`, counts.unpaid > 0 ? "text-warn" : "text-ok"]] as const;

  return (
    <div>
      <PageHead title={round.name} hint={<span className="tnum flex flex-wrap items-center gap-x-2.5 gap-y-1">{round.roundNo}-р гаргалт. {hint}. Үндсэн үнэ {money(round.sellPrice)}<ProductStatusBadge status={round.status} /></span>} back={back} actions={<>{exporter("print")}{exporter("excel")}</>} />
      {mode && <ProductOrderExport mode={mode} options={options} onChange={setOptions} onExport={runExport} error={exportError} scopeLabel="Энэ гаргалтын бүх идэвхтэй захиалга орно. Доорх хайлт, шүүлт нөлөөлөхгүй." />}
      <Panel className="mb-4 lg:mb-5">
        <div className="flex flex-wrap items-end gap-x-10 gap-y-3 px-4 py-4 lg:px-6">
          <div><div className="text-[15px] text-ink-2">Нийлүүлэгч рүү захиалах тоо</div><div className="tnum text-[30px] leading-tight font-extrabold tracking-[-0.02em] text-secondary">{summary.qty} ш</div></div>
          {numbers.map(([label, value, color]) => <div key={label}><div className="text-[15px] text-ink-2">{label}</div><div className={`tnum text-[18px] font-bold ${color}`}>{value}</div></div>)}
        </div>
        {summary.qty > 0 && (
          <div className="border-t border-line px-4 py-3.5 lg:px-6">
            <div className="flex flex-wrap gap-2">{summary.byVariant.map((variant, i) => <span key={i} className="tnum inline-flex max-w-full gap-2.5 rounded-[8px] bg-surface-2 px-3 py-1.5 text-[15px]"><span className="wrap-anywhere">{selectionValues(variant.selections, variant.size, variant.color) || "Сонголтгүй"}</span><strong>{variant.qty}</strong></span>)}</div>
            {(summary.byKind ?? []).length > 0 && <details className="mt-2"><summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-secondary">Өнгө, хэмжээ тус бүрийн нийлбэр</summary><div className="tnum text-[15px] leading-[1.6] text-ink-2">{summary.byKind!.map((kind) => <div key={kind.kind}>{kind.kind}: {kind.rows.map((row) => `${row.value} ${row.qty} ш`).join(", ")}</div>)}</div></details>}
            {summary.cancelledCount > 0 && <div className="tnum mt-2 text-[15px] text-danger">{summary.cancelledCount} мөр цуцлагдсан, тоонд орохгүй.</div>}
          </div>
        )}
      </Panel>
      <RoundBuyerList key={roundId} orders={orders} onOpenOrder={onOpenOrder} />
    </div>
  );
}
