import { useState } from "react";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { money } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";
import { useToast } from "@/lib/toast";
import type { useShopSettlements } from "./useShopSettlements";

/** Лизингээс дансаар орсон мөнгө: 1-р алхам нь бүртгэх. Өр нь «Баталгаа хүлээж байгаа» хэсэгт дүнг тулгаж баталсны дараа хаагдана. */
export function BankPayment({ page }: { page: ReturnType<typeof useShopSettlements> }) {
  const toast = useToast();
  const { selected, total, owner, scope, today } = page;
  // Цонх яг энэ шүүлтийн сонголтод хамаарна: шүүлт солигдвол өөрөө хаагдана.
  const [openFor, setOpenFor] = useState<string | null>(null);
  const [amount, setAmount] = useState("");
  const [bankRef, setBankRef] = useState("");
  const [bankDate, setBankDate] = useState(today);
  const [receiptUrl, setReceiptUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const orders = new Set([...selected.values()].map((row) => row.orderId)).size;
  const wanted = parseMoneyInput(amount, total);
  const operator = page.operators.data?.find((entry) => entry.id === owner)?.name ?? "—";

  const save = async () => {
    if (wanted === null) return;
    setError(null);
    setBusy(true);
    try {
      const body = { settlementIds: [...selected.keys()], method: "BANK_TRANSFER", amount: wanted, ownerAdminId: owner, bankRef, bankDate, receiptUrl: receiptUrl || undefined };
      await page.once(async () => {
        await adminApi.registerSettlementBank(body);
        toast.success("Гүйлгээ хадгалагдлаа. «Баталгаа хүлээж байгаа» хэсгээс дүнг тулгаж батална.");
        setOpenFor(null);
        setBankRef("");
        setReceiptUrl("");
        page.clear();
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Гүйлгээг хадгалж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };

  if (selected.size === 0 && !busy) return null;
  return (
    <>
      <div data-bottom-bar role="region" aria-label="Сонгосон тооцоо" className="sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-secondary bg-primary-soft p-3.5 lg:bottom-0 lg:mt-0 lg:rounded-none lg:border-0 lg:border-t lg:border-line lg:px-5 lg:py-4">
        <span className="tnum min-w-0 flex-1 basis-52 text-[16px]">{orders} захиалга, {selected.size} мөр. <strong className="text-[18px] whitespace-nowrap text-secondary">{money(total)}</strong></span>
        <Button className="max-lg:w-full" disabled={!page.canPick || total <= 0} onClick={() => { setAmount(String(total)); setError(null); setOpenFor(scope); }}>Дансны орлого бүртгэх</Button>
      </div>
      <WorkspaceDialog open={openFor === scope && selected.size > 0} busy={busy} title="Лизингээс дансаар орсон мөнгө" className="max-w-[560px]" onClose={() => setOpenFor(null)}>
        <div className="flex flex-col gap-4 p-5">
          <dl className="tnum m-0 flex flex-col gap-1.5 rounded-[12px] bg-surface p-3.5 text-[15px]">
            {[["Хариуцагч", operator], ["Хүлээн авагч", page.options.data?.recipientName ?? "Итгэл"], ["Сонгосон", `${orders} захиалга, ${money(total)}`]].map(([label, value]) => <div key={label} className="flex justify-between gap-3"><dt className="shrink-0 text-ink-2">{label}</dt><dd className="m-0 text-right font-semibold wrap-anywhere">{value}</dd></div>)}
          </dl>
          <fieldset disabled={busy} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
            <Field label="Орсон дүн" hint={amount.trim() && wanted === null ? `1₮-өөс ${money(total)} хүртэл бүхэл дүн бичнэ.` : `Хамгийн ихдээ ${money(total)}. Дутуу орсон бол хамгийн эрт өрөөс нь хасна.`}><Input value={amount} onChange={setAmount} inputMode="numeric" aria-invalid={amount.trim() !== "" && wanted === null} /></Field>
            <Field label="Банкны гүйлгээний дугаар" hint="Банкны нэр, давтагдашгүй дугаар."><Input value={bankRef} onChange={setBankRef} maxLength={120} placeholder="Жишээ: ХААН 240112" /></Field>
            <Field label="Орсон өдөр"><Input type="date" value={bankDate} onChange={setBankDate} /></Field>
            <Field label="Баримтын холбоос (заавал биш)"><Input value={receiptUrl} onChange={setReceiptUrl} inputMode="text" placeholder="https://" /></Field>
          </fieldset>
          <p className="m-0 text-[15px] leading-[1.45] text-ink-2">Хадгалахад өр шууд хаагдахгүй. Дараа нь «Баталгаа хүлээж байгаа» хэсэгт дүнг данстайгаа тулгаж батална.</p>
          <Button size="bar" full busyText="Хадгалж байна…" disabled={!bankRef.trim() || !bankDate || wanted === null || !page.canPick} onClick={save}>{wanted !== null ? `${money(wanted)} бүртгэх` : "Бүртгэх"}</Button>
          {error && <ErrorNote>{error}</ErrorNote>}
        </div>
      </WorkspaceDialog>
    </>
  );
}
