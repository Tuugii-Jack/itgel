"use client";

import { useState, type ReactNode } from "react";
import { Qr } from "@/components/Qr";
import { Button, ChoiceGroup, ErrorNote, Input, LinkButton, Skeleton } from "@/components/ui";
import { ClockIcon, PhoneIcon } from "@/components/ui/icons";
import { money, phoneLabel } from "@/lib/format";
import { parseMoneyInput } from "@/lib/moneyInput";
import { orderName } from "@/lib/orderName";
import type { PublicOrder, QpayInvoice, Store } from "@/types";
import { useQpayInvoice, type PayPurpose } from "../hooks/useQpayInvoice";

type Props = {
  order: PublicOrder;
  store: Store;
  ready: boolean;
  purpose?: PayPurpose;
  /** Дүнгийн дээрх нэр: «Төлөх дүн», «Одоо төлөх шимтгэл». */
  label: string;
  /** Утсанд доор нь, өргөн дэлгэцэд QR-ын хажууд гарна. */
  children?: ReactNode;
  footer?: ReactNode;
  onPaid?: () => void;
  onPayAttempt?: () => void;
  /** Автомат шалгалт 10 минутын дараа зогссон. */
  stopped?: boolean;
  /** Зогссон шалгалтыг дахин эхлүүлнэ. */
  onCheck?: () => void;
};

/** Нэг захиалгын төлбөр өөрийнх нь QR-аар. */
export function QpayPay({ order, store, ready, purpose = "ORDER", label, children, footer, onPaid, onPayAttempt, stopped, onCheck }: Props) {
  const pay = useQpayInvoice({ order, ready, purpose, onPaid, onPayAttempt });
  const nothingPaid = order.paidAmount - order.refundedAmount <= 0;
  const head = <PayHead label={label} amount={pay.invoice?.amount ?? pay.amount}>{orderName(order)}</PayHead>;
  return (
    <PayView
      head={ready && pay.split ? <SplitAmount order={order} label={label} pay={pay} /> : head}
      ready={ready}
      phone={order.contact?.phone ?? store.phone}
      chatUrl={order.contact?.chatUrl ?? null}
      invoice={pay.invoice}
      error={pay.error}
      stale={pay.stale}
      idle={pay.split}
      onRenew={() => pay.issue(pay.split || pay.fee ? pay.amount : undefined, "user")}
      waiting={waitingText({ notYet: pay.notYet, stopped, fee: pay.fee, cancelHours: !pay.cargo && nothingPaid ? store.unpaidCancelHours : 0 })}
      onCheck={async () => { onCheck?.(); await pay.verify("user"); }}
      onOpen={() => onPayAttempt?.()}
      footer={footer}
    >
      {children}
    </PayView>
  );
}

export const PayHead = ({ label, amount, children }: { label: string; amount: number; children: ReactNode }) => (
  <header className="@3xl:text-left text-center">
    <div className="text-[16px] text-ink-2 @3xl:text-[18px]">{label}</div>
    <div className="tnum mt-0.5 text-[44px] leading-[1.1] font-extrabold tracking-[-0.035em] text-secondary @3xl:text-[60px]">{money(amount)}</div>
    <div className="tnum mt-2 text-[15px] wrap-anywhere text-ink-2 @3xl:text-[18px]">{children}</div>
  </header>
);

/** Дүн, QR, банкны апп, хүлээж буй мэдээлэл. Өргөн газарт хоёр багана болно. Нэг захиалгын ч, олон захиалгын ч QR. */
export function PayView({ head, ready, phone, chatUrl, invoice, error, stale, idle, onRenew, waiting, onCheck, onOpen, children, footer }: {
  /** Дүн, нэр. Лизингийн хуваарьт төлөлтөд дүн сонгох хэсэг. */
  head: ReactNode;
  ready: boolean;
  phone: string;
  chatUrl: string | null;
  invoice: QpayInvoice | null;
  error: string | null;
  /** Энэ QR хаагдсан: өөр төхөөрөмж дээр шинэ QR гарсан. */
  stale?: boolean;
  /** Хэрэглэгч дүнгээ сонгох хүртэл QR үүсгэхгүй. */
  idle?: boolean;
  onRenew: () => unknown;
  waiting: { title: string; text: string };
  onCheck: () => unknown;
  onOpen?: () => void;
  children?: ReactNode;
  footer?: ReactNode;
}) {
  if (!ready) {
    return (
      <div className="flex flex-col gap-5">
        {head}
        <ErrorNote>QPay түр ажиллахгүй байна. <a href={`tel:${phone.replace(/\D/g, "")}`} className="tnum font-semibold">{phoneLabel(phone)}</a> дугаарт залгана уу.</ErrorNote>
        {children}
      </div>
    );
  }

  // Нэхэмжлэл ирэхэд банкны жагсаалт нэмэгддэг: доорх зүйлийг тэр болтол зурахгүй, эс бөгөөс доош үсэрнэ.
  const settled = Boolean(invoice || error || stale || idle);
  return (
    <div className="@container">
      <div className="flex flex-col gap-6 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] @3xl:grid-rows-[auto_1fr] @3xl:gap-x-14 @3xl:gap-y-8">
        <div className="@3xl:col-start-2 @3xl:pt-4">{head}</div>

        <div className="flex flex-col gap-6 empty:hidden @3xl:col-start-1 @3xl:row-span-2 @3xl:row-start-1">
          {(invoice || (!idle && !error && !stale)) && <QrPanel invoice={invoice} />}
          {error && <ErrorNote onRetry={onRenew}>{error}</ErrorNote>}
          {stale && !error && (
            <section role="status" className="flex flex-col items-start gap-3.5 rounded-[20px] bg-warn-bg p-5 text-warn">
              <div><h2 className="m-0 text-[19px] font-bold">Энэ QR хүчингүй болсон</h2><p className="mt-1 mb-0 text-[16px] leading-[1.45]">Өөр төхөөрөмж дээр шинэ QR гарсан, эсвэл захиалга өөрчлөгдсөн байна.</p></div>
              <Button size="bar" onClick={onRenew} busyText="QR үүсгэж байна…">Шинэ QR авах</Button>
            </section>
          )}
          {invoice && <BankLinks invoice={invoice} onOpen={() => onOpen?.()} />}
          {!settled && <BanksSkeleton />}
        </div>

        <div className={`flex-col gap-5 @3xl:col-start-2 @3xl:flex ${settled ? "flex" : "hidden"}`}>
          {/* Утсанд төлөх, шалгах нь түрүүлж, тайлбар нь доор. */}
          <div className="order-last flex flex-col gap-5 empty:hidden @3xl:order-none">{children}</div>
          {invoice && (
            <>
              <Waiting {...waiting} />
              <div className="flex flex-col gap-2 @3xl:flex-row @3xl:flex-wrap @3xl:items-center">
                <Button size="bar" onClick={onCheck} busyText="Шалгаж байна…" className="w-full @3xl:w-auto">Төлбөр шалгах</Button>
                <Help phone={phone} chatUrl={chatUrl} />
              </div>
            </>
          )}
          {!settled && <Skeleton className="h-[176px] w-full" />}
          {settled && footer}
        </div>
      </div>
    </div>
  );
}

/** `BankLinks`-тэй ижил нөхцөлөөр гарна: том таблетад ч жагсаалт бий. */
export const BanksSkeleton = () => (
  <div aria-hidden className="flex flex-col gap-3 pointer-fine:@3xl:hidden">
    <Skeleton className="h-6 w-44" />
    <div className="grid grid-cols-2 gap-2">{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-14" />)}</div>
  </div>
);

/** `compact` — нарийн самбар дотор: ажилтны хуудас. */
export function QrPanel({ invoice, compact }: { invoice: QpayInvoice | null; compact?: boolean }) {
  const image = invoice?.qrImage && (invoice.qrImage.startsWith("data:") ? invoice.qrImage : `data:image/png;base64,${invoice.qrImage}`);
  return (
    <div data-qr-waiting={invoice ? undefined : ""} className={`bg-primary-soft text-center text-secondary ${compact ? "rounded-[14px] p-4" : "rounded-[20px] px-4 pt-[22px] pb-5 @3xl:rounded-[28px] @3xl:px-7 @3xl:py-9"}`}>
      <div className={`mx-auto grid aspect-square w-full place-items-center overflow-hidden rounded-[14px] bg-white p-3 ${compact ? "max-w-[212px]" : "max-w-[236px] @3xl:max-w-[340px]"}`}>
        {!invoice ? <Skeleton className="size-full" />
          // QPay base64 PNG. Өргөн дэлгэцэд ч тод үлдэнэ.
          // eslint-disable-next-line @next/next/no-img-element
          : image ? <img src={image} alt="QPay QR код" className="size-full object-contain [image-rendering:pixelated]" />
            : invoice.qrText ? <Qr value={invoice.qrText} label="QPay QR код" bare /> : null}
      </div>
      <p role="status" className={`mx-auto mb-0 max-w-[330px] text-[16px] leading-[1.45] ${compact ? "mt-3" : "mt-4 @3xl:text-[18px]"}`}>
        {/* Хоёр бичвэр нэг зайд: QR ирэхэд самбарын өндөр өөрчлөгдөхгүй. */}
        <span className="grid *:col-start-1 *:row-start-1">
          <span className={invoice ? "" : "invisible"}>Банкны апп-аараа уншуулна уу. <span className="pointer-fine:@3xl:hidden">Утаснаасаа төлөх бол доороос банкаа сонгоно.</span></span>
          {!invoice && <span>QR үүсгэж байна…</span>}
        </span>
      </p>
    </div>
  );
}

/** Гар утас, таблет дээр банкны апп нээнэ. Хулганатай компьютерт апп байхгүй тул нуугдана. */
export function BankLinks({ invoice, onOpen }: { invoice: QpayInvoice; onOpen: () => void }) {
  if (invoice.urls.length === 0 && !invoice.shortUrl) return null;
  return (
    <section>
      <div className="pointer-fine:@3xl:hidden">
        <h2 className="m-0 mb-3 text-[20px] leading-tight font-bold text-secondary">Банкны апп нээх</h2>
        <div className="grid grid-cols-2 gap-2">
          {invoice.urls.map((bank) => (
            <a key={bank.link} href={bank.link} target="_blank" rel="noopener noreferrer" onClick={onOpen} className="press flex min-h-14 min-w-0 items-center gap-2.5 rounded-[12px] border border-[#d6d3d1] bg-bg px-3 py-1.5 text-[15px] leading-tight font-semibold text-ink no-underline active:bg-primary-soft">
              <BankLogo logo={bank.logo} />
              <span className="min-w-0 wrap-break-word">{bank.description || bank.name}</span>
            </a>
          ))}
        </div>
      </div>
      {invoice.shortUrl && (
        <a href={invoice.shortUrl} target="_blank" rel="noopener noreferrer" onClick={onOpen} className="mt-1 inline-flex min-h-11 items-center text-[15px] font-medium underline underline-offset-3">
          QPay холбоосоор төлөх
        </a>
      )}
    </section>
  );
}

/** Банкны лого ачаалагдаагүй бол логоны налуу хэлбэр. */
function BankLogo({ logo }: { logo: string | null }) {
  const [failed, setFailed] = useState(false);
  if (!logo || failed) return <span aria-hidden className="slant-mark mx-1 h-7 w-3 shrink-0 bg-primary" />;
  // QPay CDN — next/image domain бүртгэхгүй.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={logo} alt="" width={36} height={36} onError={() => setFailed(true)} className="size-9 shrink-0 rounded-[8px] bg-white object-contain" />;
}

/** `cancelHours` — огт төлөөгүй захиалга хэдэн цагийн дараа цуцлагдах. Хамаагүй бол 0. */
export function waitingText({ notYet, stopped, fee, cancelHours }: { notYet: boolean; stopped?: boolean; fee?: boolean; cancelHours: number }): { title: string; text: string } {
  const [title, text] = notYet
    ? ["Төлбөр хараахан ирээгүй байна", "Сая төлсөн бол түр хүлээгээд дахин шалгана уу."]
    : stopped
      ? ["Автомат шалгалт зогссон", "Төлсөн бол «Төлбөр шалгах» дарна уу. Дахин автоматаар шалгаж эхэлнэ."]
      : ["Төлбөр хүлээж байна", "Төлмөгц энэ хуудас өөрөө шинэчлэгдэнэ."];
  return { title, text: cancelHours > 0 ? `${text} ${cancelHours} цагийн дотор ${fee ? "шимтгэлээ " : ""}төлөөгүй бол захиалга цуцлагдана.` : text };
}

const Waiting = ({ title, text }: { title: string; text: string }) => (
  <div role="status" className="flex gap-3 rounded-[16px] bg-warn-bg p-4 text-warn">
    <ClockIcon />
    <div>
      <div className="text-[17px] font-bold">{title}</div>
      <p className="tnum mt-1 mb-0 text-[15px] leading-[1.45]">{text}</p>
    </div>
  </div>
);

function Help({ phone, chatUrl }: { phone: string; chatUrl: string | null }) {
  const link = "flex min-h-12 items-center justify-center gap-2 px-3 text-[16px] font-semibold text-secondary no-underline";
  return (
    <div className="flex flex-wrap justify-center gap-x-2">
      <a href={`tel:${phone.replace(/\D/g, "")}`} className={`tnum ${link}`}><PhoneIcon />Асуудал гарвал {phoneLabel(phone)}</a>
      {chatUrl && <a href={chatUrl} target="_blank" rel="noreferrer" className={`${link} underline! underline-offset-3`}>Чат бичих</a>}
    </div>
  );
}

/** Лизингийн хуваарьт төлөлт: хуваарийн дүн, бүгд, эсвэл өөр дүн. */
function SplitAmount({ order, label, pay }: { order: PublicOrder; label: string; pay: ReturnType<typeof useQpayInvoice> }) {
  const max = order.leasingPrincipalDue ?? order.dueAmount;
  const scheduled = Math.min(pay.amount, max);
  const [other, setOther] = useState(false);
  const [typed, setTyped] = useState("");
  const typedAmount = parseMoneyInput(typed) ?? 0;
  const chosen = other ? typedAmount : scheduled;
  const valid = chosen >= 1 && chosen <= max;
  const late = order.payPlan?.overdue;
  const shown = pay.invoice?.amount ?? scheduled;
  const change = (value: string) => {
    pay.reset();
    setTyped(value);
  };
  return (
    <section className="rounded-[20px] border border-warn-bd bg-warn-bg p-5 @3xl:p-6">
      <div className={`text-[17px] font-semibold ${late ? "text-danger" : "text-warn"}`}>{label}</div>
      <div className={`tnum text-[44px] leading-[1.1] font-extrabold tracking-[-0.04em] ${late ? "text-danger" : "text-warn"}`}>{money(shown)}</div>
      <p className="tnum mt-2 mb-4 text-[16px] leading-[1.5]">
        {max > shown ? `Дараа нь ${money(max - shown)} үлдэнэ.` : "Энэ төлөлтөөр лизинг дуусна."}
      </p>
      {other && (
        <div className="mb-4 flex flex-col gap-3">
          <ChoiceGroup
            options={presetsOf(max).map((n) => ({ value: String(n), label: n === max ? "Бүгд" : money(n) }))}
            value={String(typedAmount)}
            onChange={change}
          />
          <Input value={typed} onChange={change} inputMode="numeric" placeholder={`1 – ${max.toLocaleString("en-US")}₮`} aria-label="Төлөх дүн" aria-invalid={Boolean(typed) && !valid} />
          {typed && !valid && <p role="alert" className="m-0 text-[15px] text-danger">{money(max)}-өөс ихгүй, бүхэл төгрөгөөр бичнэ үү.</p>}
        </div>
      )}
      {!pay.invoice && (
        <Button size="bar" full disabled={!valid} busyText="QR үүсгэж байна…" onClick={() => pay.issue(chosen, "user")}>
          {other && valid ? `${money(chosen)} QPay-ээр төлөх` : "QPay-ээр төлөх"}
        </Button>
      )}
      <div className="mt-2 flex flex-wrap items-center justify-center gap-x-5">
        {max > shown && !other && (
          <LinkButton className="tnum min-h-11 text-[16px]" onClick={() => pay.issue(max, "user")}>Үлдсэнийг бүтнээр нь төлөх, {money(max)}</LinkButton>
        )}
        <LinkButton className="min-h-11 text-[16px]" onClick={() => { pay.reset(); setTyped(""); setOther(!other); }}>{other ? "Хуваарийн дүнгээр төлөх" : "Өөр дүн төлөх"}</LinkButton>
      </div>
    </section>
  );
}

const presetsOf = (max: number): number[] => [...new Set([0.25, 0.5, 1].map((part) => Math.max(1, Math.round(max * part))))];
