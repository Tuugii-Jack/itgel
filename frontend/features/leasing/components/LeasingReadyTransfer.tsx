"use client";

import { useState, type ReactNode } from "react";
import { Button, Confirm, ErrorNote, Field, Input, Row, Skeleton, Textarea } from "@/components/ui";
import { parseWholeQuantity } from "@/lib/adminWorkflow";
import { leasingApi, ApiError } from "@/lib/api";
import { dayLabel, money } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";
import { formatSelections } from "@/lib/options";
import { orderReplyLost } from "@/lib/orderAttempt";
import { useToast } from "@/lib/toast";
import { useKeyed } from "@/lib/useKeyed";
import type { AdminOrderDetail } from "@/types";

type Item = Awaited<ReturnType<typeof leasingApi.readyTransfer>>["items"][number];
type Preview = Awaited<ReturnType<typeof leasingApi.previewReadyTransfer>>;
type Edits = Record<string, { qty?: string; price?: string }>;
const messageOf = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

/** Хэрэглэгч авахгүй болсон барааг лизингийн бэлэн бараа болгоно: тоо, үнэ, шалтгаанаа бичээд, дүнг нь хараад баталгаажуулна. */
export function LeasingReadyTransfer({ order, onDone }: { order: AdminOrderDetail; onDone: () => unknown }) {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [edits, setEdits] = useState<Edits>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Хариу нь тасарсан: шилжсэн эсэх нь тодорхойгүй. */
  const [unsure, setUnsure] = useState(false);
  /** Урьдчилан харсан нэг дүн — нэг түлхүүр: хэдэн удаа дарсан ч нэг л шилжинэ. */
  const [key, setKey] = useState("");
  const { data, fresh, error: loadError, reload } = useKeyed(open ? order.id : null, leasingApi.readyTransfer);

  if (!open) return <Button variant="outline" onClick={() => setOpen(true)}>Бэлэн бараанд шилжүүлэх</Button>;

  const items = data?.items ?? [];
  const eligible = items.filter((item) => item.eligible);
  const blocked = items.filter((item) => !item.eligible && !item.cancelled && !item.transferred);
  const qtyOf = (item: Item) => edits[item.id]?.qty ?? String(item.availableQty);
  const priceOf = (item: Item) => edits[item.id]?.price ?? String(item.unitPrice);
  const lines = eligible
    .map((item) => ({ orderItemId: item.id, qty: parseWholeQuantity(qtyOf(item)) ?? -1, resaleUnitPrice: parseMoneyInput(priceOf(item)) ?? -1 }))
    .filter((line) => line.qty !== 0);
  const valid = lines.length > 0 && lines.every((line) => line.qty > 0 && line.qty <= (eligible.find((item) => item.id === line.orderItemId)?.availableQty ?? 0) && line.resaleUnitPrice > 0);
  // Өөрчилбөл өмнө харсан дүн хүчингүй: дахин харж баталгаажуулна.
  const touch = () => { setPreview(null); setError(null); };
  const edit = (id: string, change: Edits[string]) => { touch(); setEdits((current) => ({ ...current, [id]: { ...current[id], ...change } })); };
  const close = () => { setOpen(false); setPreview(null); setError(null); };

  const look = async () => {
    if (reason.trim().length < 3 || !valid) return setError("Шалтгаан, тоо, дахин борлуулах үнийг оруулна уу.");
    setError(null);
    try {
      setPreview(await leasingApi.previewReadyTransfer(order.id, { reason, lines }));
      setKey(crypto.randomUUID());
    } catch (e) {
      setError(messageOf(e, "Урьдчилан харах боломжгүй."));
    }
  };
  const confirm = async () => {
    setError(null);
    try {
      const known = new Set(data?.transfers.map((row) => row.id));
      const landed = unsure && (await leasingApi.readyTransfer(order.id)).transfers.some((row) => !known.has(row.id));
      if (!landed) await leasingApi.confirmReadyTransfer(order.id, { reason, lines }, key);
      toast.success(landed ? "Өмнөх хүсэлтээр шилжсэн байсан." : "Бэлэн бараанд шилжүүллээ.");
      close();
      await onDone();
    } catch (e) {
      const lost = orderReplyLost(e);
      if (lost) setUnsure(true);
      setError(`${messageOf(e, "Шилжүүлж чадсангүй.")}${lost ? " Дахин дарахад давхар шилжихгүй." : ""}`);
    }
  };

  return (
    <section aria-label="Бэлэн бараанд шилжүүлэх" className="flex w-full flex-col gap-3.5 pt-2">
      <div>
        <h3 className="m-0 text-[18px] font-bold text-secondary">Бэлэн бараанд шилжүүлэх</h3>
        <p className="mt-1 mb-0 text-[15px] leading-[1.45] text-ink-2">Төлсөн мөнгө лизингт үлдэнэ. Буцаалт биш.</p>
      </div>
      {loadError ? <ErrorNote onRetry={reload}>{loadError}</ErrorNote> : !fresh ? <Skeleton className="h-[150px]" /> : <>
        {eligible.length + blocked.length === 0 && <p className="m-0 text-[15px] text-ink-2">Шилжүүлэх боломжтой бараа алга.</p>}
        <fieldset disabled={preview !== null} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0">
          {eligible.map((item) => (
            <ItemBox key={item.id} item={item}>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Шилжүүлэх тоо" hint={`Ихдээ ${item.availableQty} ширхэг`}><Input value={qtyOf(item)} onChange={(qty) => edit(item.id, { qty })} inputMode="numeric" /></Field>
                <Field label="Дахин борлуулах үнэ" hint={`Одоогийн үнэ ${money(item.unitPrice)}`}><Input value={priceOf(item)} onChange={(price) => edit(item.id, { price })} inputMode="numeric" /></Field>
              </div>
            </ItemBox>
          ))}
          {blocked.map((item) => <ItemBox key={item.id} item={item}><p className="m-0 text-[15px] leading-[1.45] text-warn">{item.reason ?? "Энэ барааг шилжүүлэх боломжгүй."}</p></ItemBox>)}
          {eligible.length > 0 && <Field label="Шалтгаан"><Textarea value={reason} onChange={(value) => { touch(); setReason(value); }} rows={2} placeholder="Яагаад шилжүүлж байна" /></Field>}
        </fieldset>
        {data && data.transfers.length > 0 && (
          <div className="border-t border-line pt-3 text-[15px] leading-[1.45] text-ink-2">
            <div className="font-semibold text-ink">Өмнөх шилжүүлэг</div>
            {data.transfers.map((row) => <p key={row.id} className="tnum mt-1 mb-0 wrap-anywhere">{dayLabel(row.createdAt)}, {row.reason}, үлдсэн төлбөр {money(row.paidKeptAmount)}{row.wroteOffDebt ? `, хаасан өр ${money(row.dueClosedAmount)}` : ""}</p>)}
          </div>
        )}
        {preview && (
          <Confirm question="Бэлэн бараанд шилжүүлэх үү?" yes="Тийм, шилжүүлэх" busyText="Шилжүүлж байна…" onNo={() => { setPreview(null); setError(null); }} onYes={confirm}>
            <div className="mt-2 flex flex-col gap-1.5">
              {preview.lines.map((line) => <Row key={line.orderItemId} label={`${line.name}, ${line.qty} ш`} value={money(line.resaleUnitPrice)} />)}
              <Row label="Төлсөн, лизингт үлдэнэ" value={money(preview.paidKeptAmount)} />
              <Row label="Захиалгад үлдэх бараа" value={`${preview.remainingActiveQty} ш`} />
              {preview.closeDebt && preview.writeOffAmount > 0 && <Row label="Хаагдах өр" value={money(preview.writeOffAmount)} tone="warn" />}
              {!preview.closeDebt && <p className="m-0">Үлдсэн бараа байгаа тул өрийг бүхэлд нь хаахгүй.</p>}
              <p className="m-0">{preview.notice}</p>
            </div>
          </Confirm>
        )}
      </>}
      {error && <ErrorNote>{error}</ErrorNote>}
      {!preview && (
        <div className="flex flex-wrap gap-2">
          {fresh && eligible.length > 0 && <Button busyText="Бодож байна…" onClick={look}>Урьдчилан харах</Button>}
          <Button variant="ghost" onClick={close}>Болих</Button>
        </div>
      )}
    </section>
  );
}

function ItemBox({ item, children }: { item: Item; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 rounded-[12px] border border-line p-3.5">
      <div className="min-w-0">
        <div className="text-[16px] leading-[1.35] font-semibold wrap-anywhere">{item.name}</div>
        <div className="tnum text-[15px] text-ink-2">{[formatSelections(item.selections), `${item.availableQty > 0 ? item.availableQty : item.qty} ширхэг`].filter(Boolean).join(", ")}</div>
      </div>
      {children}
    </div>
  );
}
