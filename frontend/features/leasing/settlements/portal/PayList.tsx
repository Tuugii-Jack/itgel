import { useMemo, useState } from "react";
import { AskButton, ErrorNote, LinkButton } from "@/components/ui";
import { customerNameLabel, money } from "@/lib/format";
import type { SettlementLine } from "../types";
import { goodsOf, GroupBox, LineBox, Notes, Status, useFolded } from "../UnpaidList";
import { groupByOrder, type SettlementGroup } from "../view";
import { reasonOf, type ItgelPage } from "./useItgel";

/** Төлөх тооцоо: чагт, бараа, дүн. Мөрийн аль ч хэсэгт дарахад чагтлагдана, захиалгын код нь захиалгаа нээнэ. */
export function PayList({ page, lines, onOpen }: { page: ItgelPage; lines: SettlementLine[]; onOpen: (orderId: string) => void }) {
  const groups = useMemo(() => groupByOrder(lines), [lines]);
  const { folded, fold } = useFolded();
  return <ul className="m-0 list-none p-0">{groups.map((group) => {
    const only = group.items.length === 1 ? group.items[0]! : null;
    const open = !only && !folded.has(group.orderId);
    return (
      <li key={group.orderId} className="border-t border-line first:border-t-0">
        <div className="relative flex items-center gap-3.5 px-3.5 py-[13px] lg:px-5">
          {page.canSelect && <span className="flex w-[26px] shrink-0"><GroupBox page={page} group={group} id={`pay-${group.orderId}`} size="size-[26px]" /></span>}
          <div className="min-w-0 flex-1 text-[15px] leading-[1.45] text-ink-2">
            <Title page={page} group={group}>{only ? goodsOf(only) : `${group.items.length} бараа`}</Title>
            <span className="block wrap-anywhere"><LinkButton className="tnum z-1 font-semibold! max-sm:-my-2.5" onClick={() => onOpen(group.orderId)}>{group.orderCode}</LinkButton>, {customerNameLabel(group.customerName)}{!page.owner && group.items[0]!.ownerName && page.operators.data && <span className="block">Хариуцагч {group.items[0]!.ownerName}</span>}</span>
            {only ? <Money line={only} page={page} /> : <LinkButton className="z-1 mt-1 max-sm:-mb-2.5" aria-expanded={open} onClick={() => fold(group.orderId)}>{open ? "Барааг хураах" : `${group.items.length} барааг харах`}</LinkButton>}
          </div>
          <strong className="tnum shrink-0 text-[17px] font-bold min-[390px]:text-[18px]">{money(group.remaining)}</strong>
        </div>
        {open && <ul className="m-0 mb-3 list-none p-0 pl-3.5 lg:pl-5">{group.items.map((line) => (
          <li key={line.id} className="relative flex items-start gap-3.5 border-t border-line py-2.5 pr-3.5 lg:pr-5">
            {page.canSelect && <span className="flex w-[26px] shrink-0 justify-end pt-0.5"><LineBox page={page} group={group} line={line} id={`pay-${line.id}`} /></span>}
            <div className="min-w-0 flex-1 text-[15px] leading-[1.45] text-ink-2">
              <label htmlFor={`pay-${line.id}`} className={`block font-semibold wrap-anywhere text-ink ${page.canPick && line.selectable ? "cursor-pointer after:absolute after:inset-0" : ""}`}>{goodsOf(line)}</label>
              <Money line={line} page={page} />
            </div>
            <span className="tnum shrink-0 text-[16px] font-semibold">{money(line.remainingAmount)}</span>
          </li>
        ))}</ul>}
      </li>
    );
  })}</ul>;
}

function Title({ page, group, children }: { page: ItgelPage; group: SettlementGroup; children: string }) {
  const can = page.canPick && group.items.some((line) => line.selectable);
  return <label htmlFor={`pay-${group.orderId}`} className={`block text-[17px] leading-[1.3] font-bold wrap-anywhere text-ink ${can ? "cursor-pointer after:absolute after:inset-0" : ""}`}>{children}</label>;
}

/** Хэсэгчлэн төлсөн дүн, анхааруулга, түгжээтэй бол тайлах арга. */
function Money({ line, page }: { line: SettlementLine; page: ItgelPage }) {
  return (
    <>
      {line.paidAmount > 0 && <span className="tnum block">Үнэ {money(line.amount)}, төлсөн {money(line.paidAmount)}</span>}
      {line.displayStatus !== "UNPAID" && !line.lockedReason && <Status line={line} />}
      <Notes line={line} />
      {line.lockPaymentId && page.mayPay && <Unlock line={line} id={line.lockPaymentId} page={page} />}
    </>
  );
}

/** QPay-ээр түгжигдсэн бол нэхэмжлэлийг нь нээнэ: шалгах, цуцлах нь тэнд. Дансны бүртгэлийг эндээс цуцалж болно. */
function Unlock({ line, id, page }: { line: SettlementLine; id: string; page: ItgelPage }) {
  const [error, setError] = useState<string | null>(null);
  if (line.displayStatus === "QPAY_PENDING") return page.active?.id === id ? null : <LinkButton className="mt-1" disabled={page.busy} onClick={() => page.openInvoice(id)}>Нэхэмжлэл харах</LinkButton>;
  const cancel = async () => {
    setError(null);
    try {
      await page.cancel(id);
    } catch (e) {
      setError(reasonOf(e, "Цуцалж чадсангүй."));
    }
  };
  return (
    <div className="mt-2 flex flex-col gap-2">
      <AskButton size="sm" variant="outline" className="self-start" disabled={page.busy} question="Дансны бүртгэлийг цуцлах уу?" detail="Үндсэн админы бүртгэсэн, баталгаа хүлээж байгаа гүйлгээ цуцлагдана. Бараа нь «Төлөх» рүү буцна." yes="Тийм, цуцлах" busyText="Цуцалж байна…" onYes={cancel}>Бүртгэлийг цуцлах</AskButton>
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
