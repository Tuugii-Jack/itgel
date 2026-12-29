"use client";

import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import { ProductImage } from "@/components/ProductImage";
import { SearchField } from "@/components/admin/SearchField";
import { Panel, ProductStatusBadge } from "@/components/admin/shared";
import { AskButton, Button, Empty, ErrorNote, Skeleton, Stale, Tabs } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { dayLabel, money, MONTH_LABELS } from "@/lib/format";
import { useWide } from "@/lib/useWide";
import type { AdminBatchDetail, BatchProduct } from "@/types";

/** Ачаа гарсны дараа нэмэгдсэн: захиалсан тоонд орсон ч энэ ачаанд яваагүй байж болно. */
const Added = ({ product }: { product: BatchProduct }) => (product.addedQty ? <span className="tnum block text-[15px] font-semibold text-warn">Ачаа гарсны дараа нэмэгдсэн {product.addedQty} ш</span> : null);

const sum = (product: BatchProduct, key: "orderedQty" | "arrivedQty" | "remainingQty") => (product.variants ?? []).reduce((total, variant) => total + variant[key], 0);

export function BatchProducts({ batch, picking, setPicking, failureOf, onRemove, onAdded }: { batch: AdminBatchDetail; picking: boolean; setPicking: (open: boolean) => void; failureOf: (key: string) => string | undefined; onRemove: (roundId: string) => Promise<boolean>; onAdded: (count: number) => Promise<unknown> }) {
  const wide = useWide();
  const editable = batch.stage === "IN_TRANSIT";
  const remove = (product: BatchProduct) => editable && (
    <AskButton size="sm" variant="danger" danger question={`«${product.name}» барааг багцаас хасах уу?`} yes="Тийм, хасах" busyText="Хасаж байна…" detail={sum(product, "orderedQty") > 0 ? "Захиалгууд нь устахгүй, багцаас л салгагдана. Дараа дахин нэмж болно." : "Захиалгагүй гаргалт тул архивлагдана."} onYes={() => onRemove(product.roundId)}>Хасах</AskButton>
  );
  const failure = (product: BatchProduct) => failureOf(`remove:${product.roundId}`);
  const cell = "border-t border-line p-3 align-middle";
  return (
    <div className="flex flex-col gap-3.5">
      {editable && <div><Button size="sm" variant={picking ? "primary" : "outline"} aria-expanded={picking} onClick={() => setPicking(!picking)}><Plus className="size-5" aria-hidden />Бараа нэмэх</Button></div>}
      {picking && editable && <RoundPicker batch={batch} onAdded={onAdded} />}
      {batch.products.length === 0 ? <Panel><Empty>{editable ? "Бараа нэмээгүй байна. Хаагдсан барааг сараар нь сонгож нэмнэ." : "Энэ багцад бараа холбогдоогүй."}</Empty></Panel>
        : wide ? (
          <Panel className="overflow-clip">
            <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.4]">
              <thead><tr className="bg-surface text-[14px] text-ink-2"><th className="p-3 pl-5 text-left font-semibold">Бараа</th>{["Захиалсан", "Ирсэн", "Дутуу"].map((name) => <th key={name} className="p-3 text-right font-semibold">{name}</th>)}<th className="p-3 text-left font-semibold">Төлөв</th><th className="pr-5"><span className="sr-only">Үйлдэл</span></th></tr></thead>
              <tbody>{batch.products.map((product) => {
                const left = sum(product, "remainingQty");
                return (
                  <tr key={product.roundId}>
                    <td className={`${cell} pl-5`}><span className="flex items-center gap-3"><ProductImage src={product.image} alt="" className="size-12 shrink-0 rounded-[9px]" /><span><strong className="block text-[16px] wrap-anywhere">{product.name}</strong><span className="tnum text-ink-2">{product.roundNo}-р гаргалт</span><Added product={product} /></span></span></td>
                    <td className={`${cell} tnum text-right`}>{sum(product, "orderedQty")} ш</td><td className={`${cell} tnum text-right`}>{sum(product, "arrivedQty")} ш</td><td className={`${cell} tnum text-right font-bold ${left > 0 ? "text-warn" : "text-ok"}`}>{left} ш</td>
                    <td className={cell}><ProductStatusBadge status={product.status} /></td>
                    <td className={`${cell} max-w-[420px] pr-5 text-right`}>{remove(product)}{failure(product) && <div className="mt-2 text-left"><ErrorNote>{failure(product)}</ErrorNote></div>}</td>
                  </tr>
                );
              })}</tbody>
            </table>
          </Panel>
        ) : (
          <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 md:grid-cols-2">{batch.products.map((product) => {
            const left = sum(product, "remainingQty");
            return (
              <li key={product.roundId} className="rounded-[14px] border border-line bg-bg p-3.5">
                <div className="flex items-start gap-3"><ProductImage src={product.image} alt="" className="size-14 shrink-0 rounded-[10px]" /><div className="min-w-0"><div className="text-[17px] leading-tight font-bold wrap-anywhere">{product.name}</div><div className="tnum mt-1 mb-1.5 text-[15px] text-ink-2">{product.roundNo}-р гаргалт<Added product={product} /></div><ProductStatusBadge status={product.status} /></div></div>
                <div className="tnum mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[15px]"><span>{sum(product, "orderedQty")} захиалсан, {sum(product, "arrivedQty")} ирсэн, <strong className={left > 0 ? "text-warn" : "text-ok"}>{left} дутуу</strong></span>{remove(product)}</div>
                {failure(product) && <div className="mt-3"><ErrorNote>{failure(product)}</ErrorNote></div>}
              </li>
            );
          })}</ul>
        )}
    </div>
  );
}

/** Хаагдсан, багцгүй гаргалтыг сараар нь сонгож нэмнэ. Сар солигдоход сонголт хоосорно. */
function RoundPicker({ batch, onAdded }: { batch: AdminBatchDetail; onAdded: (count: number) => Promise<unknown> }) {
  const [months, setMonths] = useState<{ year: number; month: number; key: string; count: number }[] | null>(null);
  const [monthKey, setMonthKey] = useState<string | null>(null);
  const [rounds, setRounds] = useState<{ key: string; rows: BatchProduct[] } | null>(null);
  const [selected, setSelected] = useState<{ key: string; ids: ReadonlySet<string> }>({ key: "", ids: new Set() });
  const [search, setSearch] = useState("");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    adminApi.batchEligibleMonths().then((list) => { if (active) { setMonths(list); setMonthKey(list[0]?.key ?? null); } }, (e) => { if (active) setLoadError(e instanceof ApiError ? e.message : "Сарууд ачаалж чадсангүй."); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (!monthKey) return;
    let active = true;
    const [year, month] = monthKey.split("-").map(Number) as [number, number];
    adminApi.batchEligibleRounds(year, month).then((rows) => { if (active) { setRounds({ key: monthKey, rows }); setLoadError(null); } }, (e) => { if (active) setLoadError(e instanceof ApiError ? e.message : "Гаргалт ачаалж чадсангүй."); });
    return () => { active = false; };
  }, [monthKey]);

  const fresh = rounds !== null && rounds.key === monthKey;
  const ids = fresh && selected.key === monthKey ? selected.ids : new Set<string>();
  const linked = new Set(batch.products.map((product) => product.roundId));
  const needle = search.trim().toLowerCase();
  const rows = (rounds?.rows ?? []).filter((row) => !needle || row.name.toLowerCase().includes(needle) || String(row.roundNo).includes(needle));
  const toggle = (id: string) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    setSelected({ key: monthKey!, ids: next });
  };
  const add = async () => {
    setError(null);
    try {
      const result = await adminApi.addBatchProduct(batch.id, { roundIds: [...ids] });
      setSelected({ key: "", ids: new Set() });
      await onAdded(Array.isArray(result) ? result.length : 1);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Нэмж чадсангүй.");
    }
  };

  return (
    <Panel title="Хаагдсан бараа нэмэх" aside="Захиалгууд нь дагаж орно" className="overflow-clip">
      <div className="flex flex-col gap-3 p-4 lg:px-6">
        {loadError && <ErrorNote>{loadError}</ErrorNote>}
        {months === null ? !loadError && <Skeleton className="h-40" /> : months.length === 0 ? <p className="m-0 text-[16px] text-ink-2">Нэмэх боломжтой хаагдсан бараа алга.</p> : (
          <>
            <Tabs chips label="Хаагдсан сар" items={months.map((entry) => ({ id: entry.key, label: `${entry.year} оны ${MONTH_LABELS[entry.month - 1]}`, count: entry.count }))} value={monthKey} onChange={setMonthKey} />
            <SearchField value={search} onChange={setSearch} placeholder="Барааны нэр, гаргалтын дугаар" />
            <Stale busy={rounds !== null && !fresh && !loadError}>
              {rounds === null ? <Skeleton className="h-40" /> : rows.length === 0 ? <p className="m-0 py-4 text-[16px] text-ink-2">Тохирох бараа алга.</p> : (
                <ul className="m-0 max-h-[340px] list-none divide-y divide-line overflow-y-auto p-0">{rows.map((row) => {
                  const inBatch = linked.has(row.roundId);
                  return (
                    <li key={row.roundId}><label className={`flex items-center gap-3 py-2.5 ${inBatch || !fresh ? "" : "cursor-pointer"}`}>
                      <input type="checkbox" aria-label={row.name} disabled={inBatch || !fresh} checked={inBatch || ids.has(row.roundId)} onChange={() => toggle(row.roundId)} className="size-5 shrink-0 accent-secondary" />
                      <ProductImage src={row.image} alt="" className="size-12 shrink-0 rounded-[9px]" />
                      <span className="min-w-0"><strong className="block text-[16px] leading-tight wrap-anywhere">{row.name}</strong><span className="tnum text-[15px] text-ink-2">{[`${row.roundNo}-р гаргалт`, row.closeAt && `${dayLabel(row.closeAt)}-нд хаагдсан`, money(row.sellPrice), row.orderedQty > 0 && `${row.orderedQty} ш, ${row.customerCount} хүн`, inBatch && "багцад байгаа"].filter(Boolean).join(", ")}</span></span>
                    </label></li>
                  );
                })}</ul>
              )}
            </Stale>
            {error && <ErrorNote>{error}</ErrorNote>}
            <div className="flex items-center justify-between gap-3"><span className="tnum text-[15px] text-ink-2">{ids.size} сонгосон</span><Button disabled={ids.size === 0} busyText="Нэмж байна…" onClick={add}>Багцад нэмэх</Button></div>
          </>
        )}
      </div>
    </Panel>
  );
}
