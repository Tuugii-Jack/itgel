"use client";

import { useState, type MouseEvent } from "react";
import { CalendarDays, Plus } from "lucide-react";
import { SearchField } from "@/components/admin/SearchField";
import { BATCH_STAGE_LABEL, PageHead, Pager } from "@/components/admin/shared";
import { Button, buttonClass, Empty, ErrorNote, Field, Input, Skeleton, Stale, Tabs } from "@/components/ui";
import { dayLabel } from "@/lib/format";
import { PAY_TEXT } from "@/lib/orderPayLine";
import { useToast } from "@/lib/toast";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminBatch, BatchProgress } from "@/types";
import { useBatches } from "../hooks/useBatches";
import { etaText, PROGRESS_TEXT, progressLine, STAGES } from "../stage";
import { BatchDetail } from "./BatchDetail";
import { CreateBatch } from "./BatchForms";

export function BatchesPage() {
  const [batchId] = useWorkspaceQuery("batch");
  const page = useBatches(!batchId);
  if (batchId) return <BatchDetail key={batchId} batchId={batchId} onBack={() => updateWorkspaceQuery({ batch: null, tab: null, order: null })} onListChanged={page.markChanged} />;
  return <List {...page} />;
}

const openBatch = (id: string) => updateWorkspaceQuery({ batch: id, tab: null });

function List({ list, loading, fresh, error, load, markChanged, filters }: ReturnType<typeof useBatches>) {
  const toast = useToast();
  const { q, progress, from, to, page } = filters;
  const [dates, setDates] = useState(Boolean(from || to));
  const summary = list?.summary;
  const total = summary ? Object.values(summary).reduce((sum, count) => sum + count, 0) : undefined;
  const filter = (values: Record<string, string | null>, replace = false) => updateWorkspaceQuery({ page: null, ...values }, replace);
  const filtered = Boolean(q || progress || from || to);
  return (
    <div>
      <PageHead title="Ачааны багц" hint="Ирсэн тоог бүртгэхэд түрүүлж захиалсан хүнд түрүүлж оногдоно." back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} />
      <details className="mb-3.5 rounded-[14px] border border-line bg-bg px-4 lg:mb-5 lg:px-6">
        <summary className="flex min-h-14 cursor-pointer list-none items-center gap-2.5 text-[17px] font-bold text-secondary"><Plus className="size-5" aria-hidden />Шинэ багц үүсгэх</summary>
        <CreateBatch onCreated={(batch) => { toast.success("Багц үүслээ. Хаагдсан бараагаа нэмээрэй."); markChanged(); updateWorkspaceQuery({ batch: batch.id, tab: "products" }); }} />
      </details>

      <div className="mb-3.5 lg:mb-5 lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <Tabs className="max-lg:-mx-4 max-lg:mb-3 max-lg:px-4 lg:px-3" label="Ирэлт" value={progress} onChange={(next) => filter({ progress: next || null })} items={[{ id: "" as BatchProgress | "", label: "Бүгд", count: total }, ...(Object.keys(PROGRESS_TEXT) as BatchProgress[]).map((id) => ({ id, label: PROGRESS_TEXT[id], count: summary?.[id] }))]} />
        <div className="flex flex-wrap items-end gap-2 lg:px-5 lg:py-3">
          <SearchField value={q} onChange={(value) => filter({ q: value || null }, true)} placeholder="Багц, код, бараа" className="min-w-0 flex-1 basis-52" />
          <Button variant="outline" aria-expanded={dates} className={`min-h-[52px]! ${from || to ? "border-secondary!" : ""}`} onClick={() => setDates(!dates)}><CalendarDays className="size-5" aria-hidden />Огноо</Button>
          {dates && <div className="grid w-full grid-cols-2 gap-2 lg:max-w-[460px]"><Field label="Эхлэх"><Input type="date" value={from} onChange={(value) => filter({ from: value || null })} /></Field><Field label="Дуусах"><Input type="date" value={to} onChange={(value) => filter({ to: value || null })} /></Field></div>}
          {filtered && <div className="flex w-full flex-wrap items-center justify-between gap-2 text-[15px] text-ink-2"><span className="tnum">{fresh ? `${list!.total} багц олдсон` : "Хайж байна…"}</span><Button size="sm" variant="ghost" onClick={() => filter({ q: null, progress: null, from: null, to: null })}>Шүүлт цэвэрлэх</Button></div>}
        </div>
      </div>

      {error && <div className="mb-3.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      <Stale busy={list !== null && !fresh && !error}>
        {list === null ? !error && <div aria-hidden className="flex flex-col gap-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[196px] rounded-[14px] lg:h-[94px]" />)}</div>
          : list.rows.length === 0 ? <Empty>{filtered ? "Шүүлтэд тохирох багц алга." : "Багц алга. «Шинэ багц үүсгэх»-ээр эхлүүлнэ."}</Empty>
          : <ul className="m-0 flex list-none flex-col gap-3 p-0">{list.rows.map((batch) => <BatchCard key={batch.id} batch={batch} />)}</ul>}
      </Stale>
      {list && <Pager page={page} pages={list.pages} busy={loading} onPage={(next) => updateWorkspaceQuery({ page: next > 1 ? String(next) : null })} />}
    </div>
  );
}

function BatchCard({ batch }: { batch: AdminBatch }) {
  const line = progressLine(batch);
  const step = STAGES.indexOf(batch.stage);
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    openBatch(batch.id);
  };
  const href = `/workspace/shop/batches?batch=${encodeURIComponent(batch.id)}`;
  const partial = batch.progress === "partial";
  return (
    <li className="flex flex-wrap items-center gap-x-7 gap-y-3.5 rounded-[14px] border border-line bg-bg p-4 lg:px-6">
      <div className="min-w-0 flex-[1.3] basis-64">
        <h2 className="m-0 text-[19px] leading-tight font-bold"><a href={href} onClick={open} className="wrap-anywhere text-secondary no-underline hover:underline">{batch.name}</a></h2>
        <div className="mt-0.5 text-[15px] text-ink-2">{etaText(batch) || `${dayLabel(batch.createdAt)}-нд үүссэн`}, {batch.orderCount} захиалга{batch.cargoRef && <>, <span className="inline-block max-w-full wrap-anywhere">{batch.cargoRef}</span></>}</div>
      </div>
      <div className="min-w-0 flex-1 basis-56">
        <div aria-hidden className="flex">{STAGES.map((stage, i) => <span key={stage} className={`-ml-[3px] h-3 flex-1 [clip-path:polygon(6px_0,100%_0,calc(100%-6px)_100%,0_100%)] first:ml-0 ${i < step ? "bg-primary" : i === step ? "bg-secondary" : "bg-line"}`} />)}</div>
        <div className="mt-2 flex justify-between gap-3 text-[15px]"><span>{batch.progress !== "in_transit" && <span className="text-ink-2">{BATCH_STAGE_LABEL[batch.stage]}. </span>}<strong className={PAY_TEXT[line.tone]}>{line.text}</strong></span><span className="tnum shrink-0"><strong>{batch.arrivedQty ?? 0}</strong> / {batch.linkedQty ?? 0} ш</span></div>
      </div>
      <a href={href} onClick={open} aria-label={`${batch.name} ${partial ? "үлдсэнийг хүлээн авах" : "нээх"}`} className={`${buttonClass({ size: "sm", variant: partial ? "primary" : "outline" })} max-lg:w-full`}>{partial ? "Үлдсэнийг хүлээн авах" : "Нээх"}</a>
    </li>
  );
}
