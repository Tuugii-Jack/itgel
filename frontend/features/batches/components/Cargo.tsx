"use client";

import { useEffect, useState } from "react";
import { ProductImage } from "@/components/ProductImage";
import { Panel } from "@/components/admin/shared";
import { Button, Confirm, ErrorNote, Input } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { money } from "@/lib/format";
import { parseNonnegativeMoneyInput } from "@/lib/moneyInput";
import { useToast } from "@/lib/toast";
import type { AdminBatchDetail, BatchArrivalVariant, BatchProduct } from "@/types";
import { variantName } from "../arrivals";

const keyOf = (product: BatchProduct, variant?: BatchArrivalVariant) => `${product.roundId}\0${variant?.key ?? ""}`;
const ordered = (product: BatchProduct) => (product.variants?.length ? product.variants.reduce((sum, variant) => sum + variant.orderedQty, 0) : product.orderedQty);

/** Нэгж карго үнэ: сонголт бүрээр. Хадгалахад захиалгуудын үлдэгдэл өөрчлөгдөх тул асууна. */
export function Cargo({ batch, onSaved, onUnsaved }: { batch: AdminBatchDetail; onSaved: () => Promise<unknown>; onUnsaved: (unsaved: boolean) => void }) {
  const toast = useToast();
  const [draft, setDraft] = useState<Readonly<Record<string, string>>>({});
  const [fill, setFill] = useState<Readonly<Record<string, string>>>({});
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canEdit = batch.stage === "IN_TRANSIT";
  const invalid = Object.values(draft).some((raw) => parseNonnegativeMoneyInput(raw) === null);

  /** Хадгалсан үнэ. Сонголтын 0 нь «үнэгүй», «бичээгүй» биш. */
  const savedOf = (product: BatchProduct, variant?: BatchArrivalVariant) => variant?.cargoFee ?? product.cargoFee;
  const valueOf = (product: BatchProduct, variant?: BatchArrivalVariant) => (canEdit ? draft[keyOf(product, variant)] : undefined) ?? String(savedOf(product, variant) || "");
  const unitOf = (product: BatchProduct, variant?: BatchArrivalVariant) => parseNonnegativeMoneyInput(valueOf(product, variant)) ?? 0;
  const totalOf = (product: BatchProduct) => (product.variants?.length ? product.variants.reduce((sum, variant) => sum + variant.orderedQty * unitOf(product, variant), 0) : product.orderedQty * unitOf(product));
  const changed = batch.products.filter((product) => (product.variants?.length ? product.variants : [undefined]).some((variant) => unitOf(product, variant) !== savedOf(product, variant)));
  const unsaved = canEdit && (invalid || changed.length > 0);
  useEffect(() => onUnsaved(unsaved), [onUnsaved, unsaved]);
  const total = batch.products.reduce((sum, product) => sum + totalOf(product), 0);
  const change = (values: Record<string, string>) => {
    setDraft((current) => ({ ...current, ...values }));
    setAsking(false);
    setError(null);
  };

  const save = async () => {
    setError(null);
    try {
      // Зөвхөн өөрчилсөн барааг илгээнэ: нээлттэй байсан хуудас бусдын хадгалсан үнийг дарахгүй.
      const result = await adminApi.saveBatchCargoFees(batch.id, changed.map((product) => {
        const variants = (product.variants ?? []).map((variant) => ({ selections: variant.selections, cargoFee: unitOf(product, variant), seen: savedOf(product, variant) }));
        return variants.length === 0 ? { roundId: product.roundId, cargoFee: unitOf(product), seen: product.cargoFee } : { roundId: product.roundId, cargoFee: variants[0]!.cargoFee, variants };
      }));
      setDraft({});
      setFill({});
      setAsking(false);
      toast.success(["Карго хадгалагдлаа.", result.changed > 0 && `${result.changed} хүнд өөрчлөгдсөн.`, result.kept > 0 && `Төлсөн ${result.kept} хүнд хуучнаараа.`].filter(Boolean).join(" "));
      if (result.qrLeft > 0) toast.error(`Хуучин дүнтэй ${result.qrLeft} QR хаагдсангүй. Дахин хадгалбал хаана.`);
      await onSaved();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Карго хадгалж чадсангүй.");
      if (e instanceof ApiError && (e.details as { code?: string } | undefined)?.code === "CARGO_CHANGED") {
        setAsking(false);
        await onSaved();
      }
    }
  };

  const row = (product: BatchProduct, variant?: BatchArrivalVariant) => {
    const name = variant ? variantName(variant) : "Сонголтгүй", qty = variant?.orderedQty ?? product.orderedQty, unit = unitOf(product, variant);
    return (
      <div key={keyOf(product, variant)} className="grid grid-cols-[minmax(0,1fr)_130px] items-center gap-x-3 gap-y-1 border-t border-line px-4 py-2.5 lg:grid-cols-[minmax(0,1fr)_90px_160px_150px] lg:px-6">
        <div className="min-w-0 text-[16px] wrap-anywhere">{name}<span className="tnum text-[15px] text-ink-2 lg:hidden">, {qty} ш</span></div>
        <div className="tnum text-right text-[16px] max-lg:hidden">{qty} ш</div>
        {canEdit ? <Input aria-label={`${product.name} ${name} нэгж карго`} value={valueOf(product, variant)} onChange={(value) => change({ [keyOf(product, variant)]: value })} inputMode="numeric" placeholder="0" className="h-11! text-right" /> : <div className="tnum text-right text-[16px]">{unit ? money(unit) : "Бичээгүй"}</div>}
        <div className="tnum text-right text-[16px] font-bold max-lg:col-span-2">{money(qty * unit)}</div>
      </div>
    );
  };

  return (
    <div className="flex flex-col gap-3.5">
      <p className="m-0 text-[15px] leading-[1.5] text-ink-2">{canEdit ? "Нэг ширхгийн карго үнэ, сонголт бүрээр. Багц агуулахад орсны дараа өөрчлөх боломжгүй." : "Карго үнийг зөвхөн «Зам дээр» шатанд өөрчилнө."}</p>
      {batch.products.map((product) => (
        <Panel key={product.roundId} className="overflow-clip">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3.5 lg:px-6">
            <ProductImage src={product.image} alt="" className="size-12 shrink-0 rounded-[9px]" />
            <div className="min-w-0 flex-1 basis-40"><h3 className="m-0 text-[17px] leading-tight font-bold wrap-anywhere">{product.name}</h3><div className="tnum mt-0.5 text-[15px] text-ink-2">{ordered(product)} ш, {money(totalOf(product))}</div></div>
            {canEdit && (product.variants?.length ?? 0) > 1 && <label className="flex items-center gap-2 text-[15px] text-ink-2">Бүгдэд<span className="w-[130px]"><Input aria-label={`${product.name} бүх сонголтод нэгж карго`} value={fill[product.roundId] ?? ""} onChange={(value) => { setFill({ ...fill, [product.roundId]: value }); change(Object.fromEntries(product.variants!.map((variant) => [keyOf(product, variant), value]))); }} inputMode="numeric" placeholder="Нэг үнэ" className="h-11! text-right" /></span></label>}
          </div>
          {product.variants?.length ? product.variants.map((variant) => row(product, variant)) : row(product)}
        </Panel>
      ))}
      <Panel className="px-4 py-4 lg:px-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[16px]">Багцын нийт карго <strong className="tnum ml-1 text-[22px] font-extrabold tracking-[-0.02em] text-secondary">{money(total)}</strong></span>
          {canEdit && !asking && <Button disabled={invalid || changed.length === 0} onClick={() => setAsking(true)}>Карго хадгалах</Button>}
        </div>
        {invalid && <div className="mt-3"><ErrorNote>Карго үнийг бүхэл төгрөгөөр бичнэ үү.</ErrorNote></div>}
        {asking && canEdit && <div className="mt-3"><Confirm question="Карго үнийг хадгалах уу?" yes="Тийм, хадгалах" busyText="Хадгалж байна…" onNo={() => setAsking(false)} onYes={save}>Нийт {money(total)} болно. Каргогоо төлөөгүй хүмүүсийн төлөх дүн шинээр бодогдоно, төлсөнд хуучнаараа.</Confirm></div>}
        {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      </Panel>
    </div>
  );
}
