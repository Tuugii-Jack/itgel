"use client";

import { useState } from "react";
import { Printer } from "lucide-react";
import { CallButton, OrderBadge } from "@/components/admin/shared";
import { Button, Confirm, ErrorNote, Skeleton } from "@/components/ui";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { orderReplyLost } from "@/lib/orderAttempt";
import { createReadGuard } from "@/lib/readGuard";
import type { CounterPay } from "../api";
import { counterWays, duesOf, payableLines, WAY_BY, type PayWay } from "../counter";
import { receiptRows, type GiveTarget } from "../target";
import { CounterWay } from "./CounterWay";
import { DueSection } from "./DueSection";
import { GiveItems, giveQty, NO_CHOICE } from "./GiveItems";

const frame = "flex flex-col gap-3.5 lg:gap-0 lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg";

export function HandoverDetailSkeleton() {
  return <div aria-hidden className={frame}><Skeleton className="h-[72px] lg:m-6" /><Skeleton className="h-[230px] rounded-[14px] lg:rounded-none" /><Skeleton className="h-[230px] rounded-[14px] lg:mt-px lg:rounded-none" /></div>;
}

/** Утас, захиалга. Утсан дээр хуудасны толгойд, компьютерт самбарын толгойд гарна. */
export function TargetFacts({ target }: { target: GiveTarget }) {
  return (
    <>
      <div className="tnum mt-0.5 text-[16px] text-ink">{phoneLabel(target.phone)}{target.title && <span className="text-ink-2">, {target.title}</span>}</div>
      {target.email && <div className="text-[15px] wrap-anywhere text-ink-2">{target.email}</div>}
      {target.status && target.status !== "ARRIVED" && <div className="mt-1.5"><OrderBadge status={target.status} /></div>}
    </>
  );
}

/** Нэг хүний бараа. Хүн солигдоход `key`-ээр шинээр үүснэ: өмнөх сонголт дамжихгүй. */
export function HandoverDetail({ target, checking, checkError, onCheck, onGiven, onPrint }: {
  target: GiveTarget;
  /** Төлбөрийг дахин шалгаж байна: тэр хооронд олгохгүй. */
  checking: boolean;
  checkError: string | null;
  onCheck: () => Promise<boolean>;
  /** `paid` — дэлгүүрт авсан мөнгө: «18,000₮ картаар». */
  onGiven: (pieces: number, paid?: string) => Promise<unknown>;
  onPrint: (rows: { id: string; qty: number }[]) => void;
}) {
  const [choice, setChoice] = useState(NO_CHOICE);
  const [checked, setChecked] = useState(false);
  const [giving, setGiving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const single = target.code !== null;
  const { user } = useAdminSession();
  const ways = target.counter.size > 0 ? counterWays(user?.role) : [];
  const [wanted, setWanted] = useState<PayWay>("QPAY");
  const way = ways.includes(wanted) ? wanted : "QPAY";
  const [reference, setReference] = useState("");
  /** Мөнгөө авсан эсэхийг асууж байна. Нэг асуулт нэг түлхүүртэй: хариу нь тасарсны дараа дахин дарахад давхар бүртгэхгүй. */
  const [asking, setAsking] = useState<(CounterPay & { key: string }) | null>(null);
  /** Утсанд асуулт дарсан товчны яг байранд гарна: давхар товшилт мөнгө авсан гэж батлахгүй. */
  const [guard] = useState(() => createReadGuard(700));
  const lines = way === "QPAY" ? target.lines : payableLines(target);
  const chosen = lines.filter((line) => line.ready && (line.give || single) && !choice.off.has(line.id));
  const pieces = chosen.reduce((total, line) => total + giveQty(choice, line), 0);
  const allowed = chosen.length > 0 && chosen.every((line) => line.give);
  const waitsPayment = !allowed && (target.shopDue > 0 || target.leasingDue > 0) && lines.some((line) => line.ready && !line.give);
  const dues = way === "QPAY" ? [] : duesOf(chosen, target.counter), amount = dues.reduce((total, due) => total + due.amount, 0);
  const items = chosen.map((line) => ({ itemId: line.id, qty: giveQty(choice, line), expectedHandedQty: line.handed }));

  const check = async () => {
    setChecked(false);
    if (await onCheck()) setChecked(true);
  };
  const give = async () => {
    setError(null);
    setGiving(true);
    try {
      const result = await adminApi.handoverPartial({
        items,
        idempotencyKey: crypto.randomUUID(),
      });
      await onGiven(result.pieceCount ?? result.itemCount);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хүлээлгэн өгч чадсангүй.");
      // Өөр ажилтан түрүүлж олгосон байж болно: тоог шинэчилнэ, сонголт хэвээр.
      if (e instanceof ApiError && e.status === 409) void onCheck();
    } finally {
      setGiving(false);
    }
  };

  const ask = () => {
    if (way === "QPAY" || amount <= 0) return give();
    setError(null);
    if (way === "BANK_TRANSFER" && !reference.trim()) return setError("Банкны хуулга дээрх гүйлгээний дугаарыг бичнэ үү.");
    guard.arm();
    setAsking({ items, method: way, dues, ...(way === "BANK_TRANSFER" && { reference: reference.trim() }), key: crypto.randomUUID() });
  };
  const pay = async () => {
    if (!asking || !guard.ready()) return;
    setError(null);
    try {
      const result = await adminApi.handoverPay(asking);
      await onGiven(result.pieceCount, `${money(asking.dues.reduce((total, due) => total + due.amount, 0))} ${WAY_BY[asking.method]}`);
    } catch (e) {
      if (orderReplyLost(e)) return setError("Хариу ирсэнгүй, бүртгэгдсэн байж магадгүй. Дахин дарна уу: давхар бүртгэхгүй.");
      // Дүн, төлбөр, олголт нь өөрчлөгдсөн байж болно: шинэ байдлыг харж байж дахин шийднэ.
      setAsking(null);
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
      void onCheck();
    }
  };
  const locked = giving || asking !== null;

  return (
    <section aria-label="Олгох бараа" className="max-lg:pb-24">
      <div className={frame}>
        <header className="flex items-center justify-between gap-3 px-6 py-5 max-lg:hidden">
          <div className="min-w-0"><h2 className="m-0 text-[27px] leading-[1.15] font-extrabold tracking-[-0.03em] text-secondary">{customerNameLabel(target.name)}</h2><TargetFacts target={target} /></div>
          <CallButton name={target.name} phone={target.phone} text />
        </header>
        <DueSection target={target} checked={checked && !checking} onCheck={check} qpay={way === "QPAY"}>
          {ways.length > 1 && <CounterWay ways={ways} way={way} onWay={(next) => { setWanted(next); setError(null); }} reference={reference} onReference={setReference} locked={locked} />}
        </DueSection>
        <GiveItems lines={lines} choice={choice} onChange={setChoice} single={single} locked={locked} />
        <p className="m-0 text-[14px] leading-[1.45] text-ink-2 max-lg:px-1 lg:border-t lg:border-line lg:px-6 lg:py-4">QR бол хайлт. Хүлээн авагчаар цаасан баримтад гарын үсэг зуруулаад дараа нь өгсөн гэж дарна.</p>
        <div data-bottom-bar className="z-20 border-t border-line bg-bg px-4 py-3 max-lg:fixed max-lg:inset-x-0 max-lg:bottom-[calc(4rem+env(safe-area-inset-bottom))] lg:px-6 lg:py-4">
          {(error ?? checkError) && <div className="mb-3"><ErrorNote>{error ?? checkError}</ErrorNote></div>}
          {!waitsPayment && amount <= 0 && target.blockReason && <div className="mb-3 text-[15px] font-semibold text-ink-2">{target.blockReason}</div>}
          {asking ? (
            <Confirm question={`${money(amount)}-ийг ${WAY_BY[asking.method]} авсан уу?`} yes="Тийм, авсан" busyText="Бүртгэж байна…" onNo={() => { setAsking(null); if (error) void onCheck(); setError(null); }} onYes={pay}>
              Төлбөр бүртгэгдэж, {pieces} ширхэг өгөгдөнө. Буруу бүртгэвэл зөвхөн ADMIN буцаалтаар засна.
            </Confirm>
          ) : <div className="flex gap-2.5">
            <Button size="lg" variant="outline" aria-label="Баримт хэвлэх" disabled={!target.canPrint} onClick={() => onPrint(receiptRows(target.lines, { single, giving: new Map(chosen.map((line) => [line.id, giveQty(choice, line)])), ticked: choice.receipt }))} className="shrink-0 max-lg:w-14 max-lg:px-0"><Printer className="size-[22px]" aria-hidden /><span className="text-[16px] font-semibold max-lg:hidden">Баримт хэвлэх</span></Button>
            <Button size="lg" full disabled={!allowed || checking} className={waitsPayment ? "px-2! border-line! bg-line! text-ink-2! opacity-100!" : ""} busyText="Олгож байна…" onClick={ask}>{waitsPayment ? "Төлбөр орохыг хүлээж байна" : chosen.length === 0 ? "Бараа сонгоно уу" : amount > 0 ? `${money(amount)} авч, ${pieces} ш өгөх` : `Хүлээлгэн өгөх, ${pieces} ш`}</Button>
          </div>}
        </div>
      </div>
    </section>
  );
}
