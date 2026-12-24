import { useEffect, useRef, useState } from "react";
import { AskButton, Button, ErrorNote } from "@/components/ui";
import { BankLinks, QrPanel } from "@/features/payments/components/QpayPay";
import { money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { SettlementInvoice } from "../types";
import { reasonOf, type ItgelPage, type OpenInvoice } from "./useItgel";

/** QPay-ээс ирсэн холбоосоор код ажиллуулахгүй. */
const safe = (invoice: SettlementInvoice) => ({
  ...invoice,
  createdAt: null,
  shortUrl: invoice.shortUrl && /^https?:\/\//i.test(invoice.shortUrl) ? invoice.shortUrl : null,
  urls: invoice.urls.filter((bank) => bank.link && !/^\s*(javascript|data|vbscript):/i.test(bank.link)),
});
const hasQr = (invoice: SettlementInvoice | null) => Boolean(invoice?.qrImage || invoice?.qrText);

/** Нэхэмжлэлийг шалгах, QR-ыг дахин авах, цуцлах. Хариу нь товчнуудынхаа доор гарна. */
export function InvoiceActions({ page, active }: { page: ItgelPage; active: OpenInvoice }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const run = async (action: () => Promise<unknown>, fallback: string) => {
    setError(null);
    setNote(null);
    try {
      await action();
    } catch (e) {
      const message = reasonOf(e, fallback);
      setError(message);
      // Шинэчлэхэд нэхэмжлэл дэлгэцээс хаагдсан ч шалтгаан нь үлдэнэ.
      if (e instanceof Error && "status" in e && e.status === 409) toast.error(message);
    }
  };
  const verify = () => run(async () => {
    if (!await page.verify(active.id)) setNote("Төлбөр хараахан ороогүй байна. Сая төлсөн бол түр хүлээгээд дахин шалгана уу.");
  }, "Шалгаж чадсангүй.");
  const resume = () => run(async () => {
    if (!await page.resume(active.id)) setNote("QPay-ээс QR код олдсонгүй. Дахиад олдохгүй бол цуцлаад шинээр төлнө үү.");
  }, "Үргэлжлүүлж чадсангүй.");
  const qr = hasQr(active.invoice);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {!qr && <Button disabled={page.busy} busyText="QR авч байна…" onClick={resume}>Үргэлжлүүлэх</Button>}
        <Button variant={qr ? "primary" : "outline"} disabled={page.busy} busyText="Шалгаж байна…" onClick={verify}>Төлбөр шалгах</Button>
        <AskButton variant="outline" disabled={page.busy} question="Нэхэмжлэлийг цуцлах уу?" detail={`${active.amount === null ? "Энэ" : `${money(active.amount)} дүнтэй`} QR хүчингүй болж, бараа нь «Төлөх» рүү буцна.`} yes="Тийм, цуцлах" busyText="Цуцалж байна…" onYes={() => run(() => page.cancel(active.id), "Цуцалж чадсангүй.")}>Цуцлах</AskButton>
      </div>
      {note && <p role="status" className="m-0 text-[15px] leading-[1.45] font-medium text-warn">{note}</p>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}

/** QR, банкны апп. QR нь ирээгүй нэхэмжлэлийг шинээр үүсгэхгүй, үргэлжлүүлж авна. */
export function InvoiceCode({ invoice }: { invoice: SettlementInvoice | null }) {
  if (!invoice || !hasQr(invoice)) return (
    <p className="m-0 rounded-[14px] bg-warn-bg p-4 text-[15px] leading-[1.45] text-warn">QR код хараахан ирээгүй байна. «Үргэлжлүүлэх» дарж дахин авна уу. Шинээр үүсгэхгүй тул давхар төлөгдөхгүй.</p>
  );
  return (
    <div className="flex flex-col gap-4">
      <QrPanel compact invoice={safe(invoice)} />
      <BankLinks invoice={safe(invoice)} onOpen={() => undefined} />
    </div>
  );
}

/** Төлөгдөхийг хүлээж байгаа нэхэмжлэл. `jump` — сая үүсгэсэн: утсанд жагсаалтын дээр гардаг тул нүдэнд нь авчирна. */
export function InvoicePanel({ page, active, jump, className = "" }: { page: ItgelPage; active: OpenInvoice; jump: boolean; className?: string }) {
  const box = useRef<HTMLElement>(null);
  useEffect(() => {
    if (jump) box.current?.scrollIntoView({ block: "center" });
  }, [jump]);
  return (
    <section ref={box} aria-label="Төлөх нэхэмжлэл" className={`flex flex-col gap-4 rounded-[14px] border border-line bg-bg px-4 py-4 lg:px-6 lg:pt-5 lg:pb-[22px] ${className}`}>
      <div>
        <div className="text-[16px] text-ink-2">Итгэлд төлөх нэхэмжлэл</div>
        {active.amount !== null && <div className="tnum text-[34px] leading-[1.15] font-extrabold tracking-[-0.035em] text-secondary lg:text-[40px]">{money(active.amount)}</div>}
      </div>
      <InvoiceCode invoice={active.invoice} />
      <InvoiceActions page={page} active={active} />
      {hasQr(active.invoice) && <p className="m-0 text-[15px] leading-[1.5] text-ink-2">Төлснийхөө дараа «Төлбөр шалгах» дарна уу.</p>}
    </section>
  );
}
