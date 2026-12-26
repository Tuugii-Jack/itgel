import { useState } from "react";
import { QrCode } from "lucide-react";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { money } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";
import { MAX_SETTLEMENT_SELECTION, payRequestFromPreview } from "../selection";
import type { SettlementPreview } from "../types";
import { outcomeUnknown, reasonOf, type ItgelPage } from "./useItgel";

/** Сонгосон тооцооны нийлбэр, төлөх товчнууд. Утсанд сонголттой үед доод талд тогтож, урт жагсаалт дундаас ч төлж болно. */
export function PayPanel({ page, className = "" }: { page: ItgelPage; className?: string }) {
  const { selected, total } = page;
  const [error, setError] = useState<{ scope: string; text: string } | null>(null);
  const [partial, setPartial] = useState<string | null>(null);
  const orders = new Set([...selected.values()].map((row) => row.orderId)).size;
  const ready = page.canPick && total > 0 && !page.busy;
  const fail = (e: unknown) => setError({ scope: page.scope, text: reasonOf(e, "Төлбөр үүсгэж чадсангүй.") });
  const pay = async () => {
    setError(null);
    try {
      await page.pay({ settlementIds: [...selected.keys()] });
    } catch (e) {
      fail(e);
    }
  };
  // Доод цэсний ард тайлбар нь үлдэж, дүн, товчнууд нь бүтнээрээ харагдана.
  const stuck = selected.size > 0 ? "max-lg:sticky max-lg:bottom-[calc(1rem+env(safe-area-inset-bottom))] max-lg:z-10" : "";
  return (
    <section aria-label="Сонгосон тооцоо" data-bottom-bar={selected.size > 0 || undefined} className={`rounded-[14px] border border-line bg-bg px-4 py-4 lg:px-6 lg:pt-5 lg:pb-[22px] ${stuck} ${className}`}>
      <div className="tnum text-[16px] text-ink-2">{orders} захиалга{selected.size > orders && `, ${selected.size} мөр`} сонгосон</div>
      <div className="tnum text-[34px] leading-[1.15] font-extrabold tracking-[-0.035em] text-secondary lg:text-[40px]">{money(total)}</div>
      <div className="mt-3.5 flex flex-col gap-2 lg:mt-4">
        <Button size="bar" full disabled={!ready || page.qpayOff} busyText="QR үүсгэж байна…" onClick={pay}><QrCode className="size-5" aria-hidden />QPay-ээр төлөх</Button>
        <Button variant="outline" full disabled={!ready} onClick={() => { setError(null); setPartial(page.scope); }}>Хэсэгчлэн төлөх</Button>
      </div>
      {error?.scope === page.scope && <div className="mt-3"><ErrorNote>{error.text}</ErrorNote></div>}
      {page.qpayOff && <p className="mt-3 mb-0 text-[15px] leading-[1.45] font-medium text-warn">Итгэлийн QPay одоогоор идэвхгүй. Үндсэн админтай холбогдоно уу.</p>}
      <p className="mt-3.5 mb-0 text-[15px] leading-[1.5] text-ink-2">{selected.size >= MAX_SETTLEMENT_SELECTION ? `Нэг удаад ихдээ ${MAX_SETTLEMENT_SELECTION} мөр төлнө.` : "Дансаар шилжүүлсэн бол үндсэн админ шалгаж бүртгэнэ."}</p>
      {partial === page.scope && selected.size > 0 && <PartialPay page={page} orders={orders} onClose={() => setPartial(null)} onLost={fail} />}
    </section>
  );
}

/**
 * Дүнгээ бичиж, аль өрөнд хэд орохыг харсны дараа төлнө. Дүн өөрчлөгдвөл хуучин хуваарилалт хүчингүй.
 * `onLost` — үүссэн эсэх нь тодорхойгүй: цонх хаагдаж, шинэчилсэн жагсаалт, үүссэн нэхэмжлэл нь харагдана.
 */
function PartialPay({ page, orders, onClose, onLost }: { page: ItgelPage; orders: number; onClose: () => void; onLost: (error: unknown) => void }) {
  const { selected, total } = page;
  const [amount, setAmount] = useState(String(total));
  const [preview, setPreview] = useState<{ key: string; data: SettlementPreview } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wanted = parseMoneyInput(amount, total);
  const settlementIds = [...selected.keys()];
  const key = `${wanted}|${settlementIds.join()}`;
  const shown = preview?.key === key ? preview.data : null;
  const look = async () => {
    if (wanted === null) return;
    setError(null);
    try {
      setPreview({ key, data: await page.preview({ settlementIds, amount: wanted }) });
    } catch (e) {
      setError(reasonOf(e, "Хуваарилалт харж чадсангүй."));
    }
  };
  const pay = async () => {
    if (!shown) return;
    setError(null);
    try {
      await page.pay(payRequestFromPreview(shown));
      onClose();
    } catch (e) {
      if (!outcomeUnknown(e)) return setError(reasonOf(e, "Төлбөр үүсгэж чадсангүй."));
      onClose();
      onLost(e);
    }
  };
  return (
    <WorkspaceDialog open busy={page.busy} title="Хэсэгчлэн төлөх" className="max-w-[560px]" onClose={onClose}>
      <div className="flex flex-col gap-4 p-5">
        <p className="tnum m-0 text-[16px] text-ink-2">{orders} захиалга, {selected.size} мөр сонгосон. <strong className="text-ink">{money(total)}</strong></p>
        <Field label="Төлөх дүн" hint={amount.trim() && wanted === null ? `1₮-өөс ${money(total)} хүртэл бүхэл дүн бичнэ.` : `Хамгийн ихдээ ${money(total)}.`}>
          <Input value={amount} onChange={(value) => { setAmount(value); setPreview(null); }} inputMode="numeric" disabled={page.busy} aria-invalid={amount.trim() !== "" && wanted === null} />
        </Field>
        {shown ? (
          <>
            <div className="rounded-[12px] bg-surface p-3.5">
              <p className="mt-0 mb-2.5 text-[15px] leading-[1.45] text-ink-2">Хамгийн эрт өрөөс нь эхэлж төлнө. Сонгоогүй өрөнд орохгүй.</p>
              <ul className="tnum m-0 flex list-none flex-col gap-2 p-0 text-[15px] leading-[1.45]">{shown.allocations.map((line) => (
                <li key={line.settlementId} className="flex flex-wrap items-baseline justify-between gap-x-4">
                  <span className="min-w-0 flex-1 basis-48 wrap-anywhere"><strong className="font-semibold">{line.orderCode}</strong>, {line.productName}</span>
                  <span><strong className="font-semibold">{money(line.amount)}</strong><span className="text-ink-2">, үлдэгдэл {money(line.remainingAmount)}</span></span>
                </li>
              ))}</ul>
            </div>
            <Button size="bar" full busyText="QR үүсгэж байна…" disabled={!page.canPick || page.busy || page.qpayOff} onClick={pay}>QPay-ээр {money(shown.amount)} төлөх</Button>
          </>
        ) : <Button size="bar" full disabled={wanted === null || !page.canPick} onClick={look}>Хуваарилалт харах</Button>}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </WorkspaceDialog>
  );
}
