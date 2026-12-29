"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { PageHead } from "@/components/admin/shared";
import { SearchField } from "@/components/admin/SearchField";
import { ProductImage } from "@/components/ProductImage";
import { Button, ChoiceCard, Empty, ErrorNote, Field, IconButton, Input, Pressable, Skeleton, Slant, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminOrderPaymentChoice, validCustomerContact } from "@/lib/adminWorkflow";
import { doublePress } from "@/lib/doublePress";
import { money, phoneLabel } from "@/lib/format";
import { formatSelections, selectedSkuStock, selectionImage } from "@/lib/options";
import { ORDER_REPLY_LOST, orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import { useNavigate } from "@/lib/useNavigate";
import { useToast } from "@/lib/toast";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { workspaceHref } from "@/lib/workspaceNavigation";
import type { AdminCustomer, SkuStock } from "@/types";
import { firstSelections, freeOf, MAX_LINES, MAX_QTY, priceIn, selectionProblem, type RoundRow } from "../lib/orderLines";
import { useSettled } from "@/lib/useSettled";
import { manualPayBody, manualPayReady, NO_PAYMENT, type ManualDraft } from "../lib/manualPay";
import { ManualPayFields, ManualPayReview } from "./ManualPay";
import { OptionSelects, QtyField, RoundPicker } from "./OrderLineFields";

type Line = RoundRow & { key: string; qty: number; selections: Record<string, string> };
type Buyer = { id: string | null; name: string; phone: string; email: string; orderCount?: number };
const NOBODY: Buyer = { id: null, name: "", phone: "", email: "" };
const messageOf = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);
const priceOf = (line: Line) => priceIn(line, line.selections);

const freeSkus = (rows: SkuStock[] | undefined) => rows?.map((row) => ({ ...row, stock: row.available ?? row.stock }));

/** Мөрийн буруу: юуг нь засахыг хэлнэ. Зөв бол `null`. */
function problemOf(line: Line, lines: Line[]): string | null {
  const wrong = selectionProblem(line.product, line.selections);
  if (wrong) return wrong;
  if (!Number.isInteger(line.qty) || line.qty < 1 || line.qty > MAX_QTY) return `Тоог 1-ээс ${MAX_QTY} хүртэл бичнэ.`;
  if (priceOf(line) <= 0) return "Энэ сонголтод үнэ тохируулаагүй байна.";
  if (line.round.type !== "ready") return null;
  const stock = selectedSkuStock(freeSkus(line.round.skuStocks), line.selections, line.product.options) ?? freeOf(line.round);
  if (stock == null) return null;
  const same = lines.filter((other) => other.round.id === line.round.id && (!line.round.skuStocks?.length || formatSelections(other.selections) === formatSelections(line.selections)));
  return same.reduce((sum, other) => sum + other.qty, 0) > stock ? `${stock} ширхэг үлдсэн.` : null;
}

const Step = ({ no, title, children, className = "" }: { no: number; title: string; children: ReactNode; className?: string }) => (
  <section aria-label={title} className={`rounded-[14px] border border-line bg-bg px-4 py-4 lg:p-6 ${className}`}>
    <h2 className="m-0 mb-4 flex items-center gap-3 text-[20px] font-bold text-secondary"><Slant className="h-8 w-10 bg-secondary-soft text-[17px] font-extrabold">{no}</Slant>{title}</h2>
    {children}
  </section>
);

export default function CreateOrderPage() {
  const { user } = useAdminSession();
  if (!isFullAdmin(user?.role)) return <Empty>Захиалга үүсгэх эрхгүй.</Empty>;
  return <CreateOrder mayRecord={user?.role === "ADMIN"} />;
}

function CreateOrder({ mayRecord }: { /** «Одоо төлсөн», «Төлөөгүй ч захиалах»: зөвхөн ADMIN. */ mayRecord: boolean }) {
  const navigate = useNavigate();
  const toast = useToast();
  const [buyer, setBuyer] = useState<Buyer>(NOBODY);
  const [isNew, setIsNew] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [paymentChoice, setPaymentChoice] = useState<"unpaid" | "confirmed_unpaid" | "paid_now">("unpaid");
  const [pay, setPay] = useState<ManualDraft>(NO_PAYMENT);
  const [asking, setAsking] = useState(false);
  const settled = useSettled(asking);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempts] = useState(orderAttempts);
  const [repeated] = useState(doublePress);

  const buyerValid = Boolean(buyer.id) || (isNew && validCustomerContact(buyer.email, buyer.phone));
  const linesValid = lines.length > 0 && lines.every((line) => !problemOf(line, lines));
  const subtotal = lines.reduce((sum, line) => sum + priceOf(line) * line.qty, 0);
  const pieces = lines.reduce((sum, line) => sum + line.qty, 0);
  const paying = mayRecord && paymentChoice === "paid_now", payValid = !paying || manualPayReady(pay, subtotal);
  const update = (key: string, patch: Partial<Line>) => setLines((rows) => rows.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  /** Сонголтгүй бараа дахин нэмэхэд тоо нь өснө. Сонголттой бол өөр хэмжээ, өнгө сонгохоор шинэ мөр болно. */
  const add = (row: RoundRow) => {
    if (repeated(row.round.id)) return;
    const added = row.product.options.length === 0 && lines.find((line) => line.round.id === row.round.id);
    if (added) return update(added.key, { qty: Math.min((added.qty || 0) + 1, MAX_QTY) });
    setLines((rows) => (rows.length >= MAX_LINES ? rows : [...rows, { ...row, selections: firstSelections(row), key: crypto.randomUUID(), qty: 1 }]));
  };

  const submit = async () => {
    setError(null);
    try {
      const form = {
        customerId: buyer.id ?? undefined,
        email: buyer.id ? undefined : buyer.email.trim() || undefined,
        phone: buyer.id ? undefined : buyer.phone.trim() || undefined,
        name: buyer.name.trim() || undefined,
        note: note.trim() || undefined,
        ...adminOrderPaymentChoice(paymentChoice),
        items: lines.map((line) => ({ productId: line.round.id, qty: line.qty, selections: line.selections })),
        ...(paying && { payment: manualPayBody(pay, subtotal) }),
      };
      const order = await adminApi.createOrder(form, attempts.keyFor(form));
      toast.success(`${order.code} үүслээ.`);
      await navigate(workspaceHref("/workspace/shop", { order: order.id }));
    } catch (e) {
      setError(orderReplyLost(e) ? ORDER_REPLY_LOST : messageOf(e, "Захиалга үүсгэж чадсангүй."));
    }
  };

  return (
    <div>
      <PageHead title="Захиалга оруулах" back={{ label: "Захиалга", href: "/workspace/shop" }} />
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,659fr)_minmax(0,444fr)] lg:items-start lg:gap-5">
        <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
          <Step no={1} title="Хэнд"><BuyerPicker buyer={buyer} setBuyer={setBuyer} isNew={isNew} setIsNew={setIsNew} /></Step>
          <Step no={2} title="Ямар бараа"><RoundPicker full={lines.length >= MAX_LINES} onPick={add} /></Step>
        </div>
        <Step no={3} title="Шалгаад үүсгэх" className="lg:sticky lg:top-[95px] lg:max-h-[calc(100dvh-115px)] lg:overflow-y-auto">
          {lines.length === 0 ? <p className="mt-0 mb-4 border-y border-line py-5 text-[16px] text-ink-2">Нэмсэн бараа энд гарна.</p> : (
            <ul className="m-0 mb-4 list-none divide-y divide-line border-y border-line p-0">
              {lines.map((line) => <LineRow key={line.key} line={line} problem={problemOf(line, lines)} onChange={(patch) => update(line.key, patch)} onRemove={() => setLines((rows) => rows.filter((row) => row.key !== line.key))} />)}
            </ul>
          )}
          <div className="flex items-baseline justify-between gap-3"><span className="tnum text-[17px] font-semibold">{pieces} ширхэг</span><span className="tnum text-[32px] leading-tight font-extrabold tracking-[-0.03em] text-secondary">{money(subtotal)}</span></div>
          <p className="mt-2 mb-4 text-[15px] leading-[1.45] text-ink-2">Карго, хүргэлт, хадгалалтын хураамж дараа нэмэгдэнэ.</p>
          <div className="mb-4 flex flex-col gap-2">
            <ChoiceCard selected={paymentChoice === "unpaid"} onSelect={() => setPaymentChoice("unpaid")} title="Төлбөр хүлээнэ">Хэрэглэгчийн сагсанд гарна. Төлмөгц «Захиалсан» болно.</ChoiceCard>
            {mayRecord && <ChoiceCard selected={paymentChoice === "confirmed_unpaid"} onSelect={() => setPaymentChoice("confirmed_unpaid")} title="Төлөөгүй ч захиалах">Шууд «Захиалсан» болно. Бүрэн төлөх хүртэл барааг олгохгүй.</ChoiceCard>}
            {mayRecord && <ChoiceCard selected={paymentChoice === "paid_now"} onSelect={() => setPaymentChoice("paid_now")} title="Одоо төлсөн">Төлбөр нь захиалгатай хамт бүртгэгдэнэ. Бүтэн төлсөн бол шууд «Захиалсан» болно.</ChoiceCard>}
          </div>
          {paying && subtotal > 0 && <div className="mb-4 flex flex-col gap-3.5 rounded-[14px] border border-line p-4"><ManualPayFields draft={pay} due={subtotal} onChange={(patch) => setPay((old) => ({ ...old, ...patch, ...(patch.method && patch.method !== old.method && { reference: "" }) }))} /></div>}
          <Field label="Тэмдэглэл (заавал биш)"><Textarea value={note} onChange={(value) => setNote(value.slice(0, 500))} rows={2} placeholder="Жишээ: утсаар захиалсан" /></Field>
          {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
          {asking && paying && buyerValid && linesValid && payValid ? (
            <div className="mt-4 flex flex-col gap-3.5 border-t border-line pt-4">
              <ManualPayReview draft={pay} due={subtotal} customer={buyer.name.trim() || buyer.phone || buyer.email} />
              <Button full size="lg" busyText="Үүсгэж байна…" disabled={!settled} onClick={submit}>Тийм, захиалга үүсгэх</Button>
              <Button full variant="outline" onClick={() => setAsking(false)}>Буцаж засах</Button>
            </div>
          ) : <Button full size="lg" className="mt-4" busyText="Үүсгэж байна…" disabled={!buyerValid || !linesValid || !payValid} onClick={paying ? () => setAsking(true) : submit}>Захиалга үүсгэх</Button>}
          {buyerValid && linesValid && !payValid && <p className="mt-2 mb-0 text-center text-[15px] text-ink-2">{pay.method === null ? "Яаж төлснийг сонгоно уу." : pay.method === "BANK_TRANSFER" && !pay.reference.trim() ? "Гүйлгээний дугаар бичнэ үү." : "Орсон дүнгээ шалгана уу."}</p>}
          {(!buyerValid || !linesValid) && <p className="mt-2 mb-0 text-center text-[15px] text-ink-2">{!buyerValid ? "Хэрэглэгчээ сонгоно уу." : lines.length === 0 ? "Бараа нэмнэ үү." : "Улаанаар тэмдэглэсэн барааг засна уу."}</p>}
        </Step>
      </div>
    </div>
  );
}

function BuyerPicker({ buyer, setBuyer, isNew, setIsNew }: { buyer: Buyer; setBuyer: (buyer: Buyer) => void; isNew: boolean; setIsNew: (value: boolean) => void }) {
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{ query: string; rows: AdminCustomer[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [linked] = useWorkspaceQuery("customer");
  const pick = (customer: AdminCustomer) => {
    setBuyer({ id: customer.id, name: customer.name ?? "", phone: customer.phone ?? "", email: customer.email ?? "", orderCount: customer.orderCount });
    setQuery("");
  };
  const pickLinked = useRef(pick);
  useEffect(() => {
    if (!linked) return;
    let active = true;
    adminApi.customer(linked).then((customer) => { if (active) pickLinked.current(customer); }, (e) => { if (active) setError(messageOf(e, "Хэрэглэгч ачаалж чадсангүй.")); });
    return () => { active = false; };
  }, [linked]);
  const text = query.trim();
  useEffect(() => {
    if (text.length < 2 || isNew) return;
    let active = true;
    const timer = setTimeout(() => {
      setError(null);
      adminApi.customers({ q: text, pageSize: 8 }).then((result) => { if (active) setFound({ query: text, rows: result.data }); }, (e) => { if (active) setError(messageOf(e, "Хайж чадсангүй.")); });
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [text, isNew]);

  if (buyer.id) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border-2 border-secondary bg-primary-soft p-4">
        <div className="min-w-0"><div className="text-[18px] font-bold">{buyer.name || "Нэргүй"}</div><div className="tnum text-[16px] wrap-anywhere">{phoneLabel(buyer.phone)}{buyer.email ? `, ${buyer.email}` : ""}{buyer.orderCount ? `, ${buyer.orderCount} захиалгатай` : ""}</div></div>
        <Button size="sm" variant="outline" onClick={() => setBuyer(NOBODY)}>Солих</Button>
      </div>
    );
  }
  if (isNew) {
    return (
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Утас" hint="Утас, и-мэйлийн аль нэг заавал"><Input value={buyer.phone} onChange={(value) => setBuyer({ ...buyer, phone: value.replace(/\D/g, "").slice(0, 8) })} inputMode="tel" placeholder="99112233" autoFocus /></Field>
        <Field label="Нэр"><Input value={buyer.name} onChange={(name) => setBuyer({ ...buyer, name })} maxLength={80} placeholder="Хэрэглэгчийн нэр" /></Field>
        <div className="sm:col-span-2"><Field label="И-мэйл (заавал биш)"><Input value={buyer.email} onChange={(email) => setBuyer({ ...buyer, email })} type="email" placeholder="user@gmail.com" /></Field></div>
        <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => setIsNew(false)}>Бүртгэлтэй хүнээс хайх</Button>
      </div>
    );
  }
  const rows = found?.query === text ? found.rows : null;
  const start = () => {
    setIsNew(true);
    if (/^[5-9]\d{7}$/.test(text)) setBuyer({ ...NOBODY, phone: text });
  };
  return (
    <>
      <SearchField value={query} onChange={setQuery} maxLength={60} placeholder="Утас, нэр, и-мэйл" />
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      {text.length >= 2 && !error && (rows === null ? <Skeleton className="mt-3 h-16" /> : rows.length > 0 && (
        <ul className="mt-3 mb-0 list-none divide-y divide-line rounded-[12px] border border-line p-0">
          {rows.map((customer) => <li key={customer.id}><Pressable onClick={() => pick(customer)} className="flex min-h-16 w-full flex-col justify-center px-4 py-2 text-left hover:bg-surface active:bg-primary-soft"><span className="text-[16px] font-semibold">{customer.name ?? "Нэргүй"}</span><span className="tnum text-[15px] text-ink-2">{phoneLabel(customer.phone)}{customer.email ? `, ${customer.email}` : ""}</span></Pressable></li>)}
        </ul>
      ))}
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-[15px] text-ink-2">
        {rows?.length === 0 ? "Ийм хэрэглэгч олдсонгүй." : "Бүртгэлгүй бол утсаар нь шинээр үүсгэнэ."}
        <Button size="sm" variant="outline" onClick={start}>Шинэ хэрэглэгч</Button>
      </div>
    </>
  );
}

function LineRow({ line, problem, onChange, onRemove }: { line: Line; problem: string | null; onChange: (patch: Partial<Line>) => void; onRemove: () => void }) {
  const { product, round } = line;
  return (
    <li className="py-3.5">
      <div className="flex items-start gap-3">
        <ProductImage src={selectionImage(product, line.selections)} alt="" className="size-[52px] shrink-0 rounded-[10px]" />
        <div className="min-w-0 flex-1"><div className="text-[16px] leading-[1.3] font-semibold wrap-break-word">{product.name}</div><div className="tnum text-[15px] text-ink-2">{round.type === "ready" ? "Бэлэн бараа" : "Урьдчилсан"}, {round.roundNo}-р гаргалт</div></div>
        <IconButton label={`${product.name} хасах`} onClick={onRemove} className="-mt-1.5 -mr-2"><Trash2 className="size-5" aria-hidden /></IconButton>
      </div>
      <OptionSelects product={product} selections={line.selections} onChange={(selections) => onChange({ selections })} />
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <QtyField name={product.name} qty={line.qty} onChange={(qty) => onChange({ qty })} />
        <span className="tnum text-[17px] font-bold">{money(priceOf(line) * line.qty)}</span>
      </div>
      {problem && <p role="alert" className="mt-2 mb-0 text-[15px] font-semibold text-danger">{problem}</p>}
    </li>
  );
}
