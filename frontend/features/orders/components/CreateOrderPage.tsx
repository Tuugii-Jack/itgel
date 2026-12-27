"use client";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Trash2 } from "lucide-react";
import { PageHead } from "@/components/admin/shared";
import { SearchField } from "@/components/admin/SearchField";
import { ProductImage } from "@/components/ProductImage";
import { Button, ChoiceCard, Empty, ErrorNote, Field, IconButton, Input, Pressable, Skeleton, Slant, Stale, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminOrderPaymentChoice, parseWholeQuantity, validCustomerContact } from "@/lib/adminWorkflow";
import { doublePress } from "@/lib/doublePress";
import { dayLabel, money, phoneLabel } from "@/lib/format";
import { comboOf, formatSelections, optionCombinations, optionValueMissing, priceForSelections, selectedSkuStock, selectionImage } from "@/lib/options";
import { ORDER_REPLY_LOST, orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import { useNavigate } from "@/lib/useNavigate";
import { useToast } from "@/lib/toast";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { workspaceHref } from "@/lib/workspaceNavigation";
import type { AdminCustomer, AdminProduct, AdminRound, SkuStock } from "@/types";

type RoundRow = { product: AdminProduct; round: AdminRound };
type Line = RoundRow & { key: string; qty: number; selections: Record<string, string> };
type Buyer = { id: string | null; name: string; phone: string; email: string; orderCount?: number };
const NOBODY: Buyer = { id: null, name: "", phone: "", email: "" };
const MAX_LINES = 30;
const MAX_QTY = 50;
const messageOf = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);
const priceOf = (line: Line) => priceForSelections(line.round.sellPrice, line.round.optionPrices, line.selections);

/** Захиалж болох тоо: бусдын захиалгад нөөцөлсөн нь ороогүй. */
const freeOf = (round: { stock?: number; available?: number }) => round.available ?? round.stock;
const freeSkus = (rows: SkuStock[] | undefined) => rows?.map((row) => ({ ...row, stock: row.available ?? row.stock }));

/** Мөрийн буруу: юуг нь засахыг хэлнэ. Зөв бол `null`. */
function problemOf(line: Line, lines: Line[]): string | null {
  const missing = line.product.options.find((option) => !line.selections[option.name]);
  if (missing) return `${missing.name} сонгоно уу.`;
  if (comboOf(line.product, line.selections)?.unavailable) return "Ийм хослол байхгүй. Өөр сонголт авна уу.";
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
  return <CreateOrder />;
}

function CreateOrder() {
  const navigate = useNavigate();
  const toast = useToast();
  const [buyer, setBuyer] = useState<Buyer>(NOBODY);
  const [isNew, setIsNew] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);
  const [paymentChoice, setPaymentChoice] = useState<"unpaid" | "confirmed_unpaid">("unpaid");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [attempts] = useState(orderAttempts);
  const [repeated] = useState(doublePress);

  const buyerValid = Boolean(buyer.id) || (isNew && validCustomerContact(buyer.email, buyer.phone));
  const linesValid = lines.length > 0 && lines.every((line) => !problemOf(line, lines));
  const subtotal = lines.reduce((sum, line) => sum + priceOf(line) * line.qty, 0);
  const pieces = lines.reduce((sum, line) => sum + line.qty, 0);
  const update = (key: string, patch: Partial<Line>) => setLines((rows) => rows.map((line) => (line.key === key ? { ...line, ...patch } : line)));
  /** Сонголтгүй бараа дахин нэмэхэд тоо нь өснө. Сонголттой бол өөр хэмжээ, өнгө сонгохоор шинэ мөр болно. */
  const add = (row: RoundRow) => {
    if (repeated(row.round.id)) return;
    const added = row.product.options.length === 0 && lines.find((line) => line.round.id === row.round.id);
    if (added) return update(added.key, { qty: Math.min((added.qty || 0) + 1, MAX_QTY) });
    const real = (picked: Record<string, string>) => !comboOf(row.product, picked)?.unavailable;
    const selections = row.round.skuStocks?.find((sku) => sku.stock > 0 && real(sku.selections))?.selections ?? (row.product.combos?.some((combo) => combo.unavailable) ? optionCombinations(row.product.options).find(real) : undefined) ?? Object.fromEntries(row.product.options.map((option) => [option.name, option.values[0] ?? ""]));
    setLines((rows) => (rows.length >= MAX_LINES ? rows : [...rows, { ...row, selections: { ...selections }, key: crypto.randomUUID(), qty: 1 }]));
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
          <Step no={2} title="Ямар бараа"><ProductPicker full={lines.length >= MAX_LINES} onAdd={add} /></Step>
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
            <ChoiceCard selected={paymentChoice === "unpaid"} onSelect={() => setPaymentChoice("unpaid")} title="Төлбөр хүлээнэ">Хэрэглэгч QPay-ээр төлсний дараа баталгаажна.</ChoiceCard>
            <ChoiceCard selected={paymentChoice === "confirmed_unpaid"} onSelect={() => setPaymentChoice("confirmed_unpaid")} title="Төлөөгүй ч баталгаажуулах">Үлдэгдэлтэй захиалга болж үлдэнэ.</ChoiceCard>
          </div>
          <Field label="Тэмдэглэл (заавал биш)"><Textarea value={note} onChange={(value) => setNote(value.slice(0, 500))} rows={2} placeholder="Жишээ: утсаар захиалсан" /></Field>
          {error && <div className="mt-4"><ErrorNote>{error}</ErrorNote></div>}
          <Button full size="lg" className="mt-4" busyText="Үүсгэж байна…" disabled={!buyerValid || !linesValid} onClick={submit}>Захиалга үүсгэх</Button>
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

function ProductPicker({ full, onAdd }: { full: boolean; onAdd: (row: RoundRow) => void }) {
  const [query, setQuery] = useState("");
  const [products, setProducts] = useState<AdminProduct[] | null>(null);
  const [page, setPage] = useState({ page: 1, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const requests = useRef(0);
  const text = query.trim();
  const fetchPage = (next: number) => adminApi.products({ q: text || undefined, page: next > 1 ? next : undefined, pageSize: 100, sort: "name" });
  useEffect(() => {
    const counter = requests;
    const request = ++counter.current;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const { data, meta } = await adminApi.products({ q: text || undefined, pageSize: 100, sort: "name" });
        if (request !== counter.current) return;
        setProducts(data);
        setPage({ page: 1, pages: meta?.pages ?? 1 });
      } catch (e) {
        if (request === counter.current) setError(messageOf(e, "Бараа ачаалж чадсангүй."));
      } finally {
        if (request === counter.current) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); counter.current++; };
  }, [text, attempt]);
  const more = async () => {
    const request = requests.current;
    setMoreLoading(true);
    setError(null);
    try {
      const { data } = await fetchPage(page.page + 1);
      if (request !== requests.current) return;
      setProducts((rows) => [...(rows ?? []), ...data.filter((row) => !rows?.some((other) => other.id === row.id))]);
      setPage({ ...page, page: page.page + 1 });
    } catch (e) {
      if (request === requests.current) setError(messageOf(e, "Ачаалж чадсангүй."));
    } finally {
      setMoreLoading(false);
    }
  };
  const rows: RoundRow[] = (products ?? []).flatMap((product) => (product.rounds ?? [])
    .filter((round) => !round.deletedAt && round.ownerKind !== "LEASING" && ["ACTIVE", "CLOSED"].includes(round.status))
    .map((round) => ({ product, round })));
  return (
    <>
      <SearchField value={query} onChange={setQuery} maxLength={60} placeholder="Барааны нэр" />
      {error && <div className="mt-3"><ErrorNote onRetry={() => setAttempt(attempt + 1)}>{error}</ErrorNote></div>}
      <Stale busy={loading && products !== null} className="mt-3">
        {products === null ? !error && <div className="flex flex-col gap-3">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[76px]" />)}</div> : rows.length === 0 ? <Empty>Тохирох бараа олдсонгүй.</Empty> : (
          <ul className="m-0 max-h-[60dvh] list-none divide-y divide-line overflow-y-auto border-t border-line p-0 lg:max-h-[640px]">
            {rows.map((row) => {
              const { product, round } = row;
              const sold = round.type === "ready" && (freeOf(round) ?? 0) <= 0;
              // Нэг бараа хэд хэдэн гаргалттай бол л дугаараар нь ялгана.
              const no = rows.filter((other) => other.product.id === product.id).length > 1 ? `, ${round.roundNo}-р гаргалт` : "";
              const detail = round.type === "ready" ? `Бэлэн, ${sold ? "дууссан" : `${freeOf(round)} ширхэг үлдсэн`}` : `Урьдчилсан${round.status === "CLOSED" ? ", хаагдсан" : round.closeAt ? `, ${dayLabel(round.closeAt)}-нд хаагдана` : ""}`;
              return (
                <li key={round.id} className="flex items-center gap-3.5 py-3">
                  <ProductImage src={product.images[0]} alt="" className="size-14 shrink-0 rounded-[10px]" />
                  <div className="min-w-0 flex-1"><div className="text-[16px] leading-[1.3] font-semibold wrap-break-word">{product.name}</div><div className="tnum text-[14px] leading-[1.45] text-ink-2 lg:text-[15px]">{detail}{no}</div><div className="tnum text-[16px] font-bold">{money(round.sellPrice)}</div></div>
                  <Button size="sm" variant="soft" aria-label={`${product.name} нэмэх`} disabled={full || sold} onClick={() => onAdd(row)}>Нэмэх</Button>
                </li>
              );
            })}
          </ul>
        )}
      </Stale>
      {products !== null && page.page < page.pages && <Button variant="outline" full className="mt-3" loading={moreLoading} onClick={more}>Цааш үзэх</Button>}
      {full && <p className="mt-3 mb-0 text-[15px] text-warn">Нэг захиалгад {MAX_LINES} мөр хүртэл.</p>}
    </>
  );
}

function LineRow({ line, problem, onChange, onRemove }: { line: Line; problem: string | null; onChange: (patch: Partial<Line>) => void; onRemove: () => void }) {
  const { product, round } = line;
  const step = "grid size-11 place-items-center text-[22px] font-semibold text-secondary active:bg-primary-soft disabled:text-muted";
  return (
    <li className="py-3.5">
      <div className="flex items-start gap-3">
        <ProductImage src={selectionImage(product, line.selections)} alt="" className="size-[52px] shrink-0 rounded-[10px]" />
        <div className="min-w-0 flex-1"><div className="text-[16px] leading-[1.3] font-semibold wrap-break-word">{product.name}</div><div className="tnum text-[15px] text-ink-2">{round.type === "ready" ? "Бэлэн бараа" : "Урьдчилсан"}, {round.roundNo}-р гаргалт</div></div>
        <IconButton label={`${product.name} хасах`} onClick={onRemove} className="-mt-1.5 -mr-2"><Trash2 className="size-5" aria-hidden /></IconButton>
      </div>
      {product.options.length > 0 && (
        <div className="mt-2.5 grid gap-2 sm:grid-cols-2">
          {product.options.map((option) => (
            <label key={option.name} className="flex flex-col gap-1 text-[14px] text-ink-2">{option.name}
              <select value={line.selections[option.name] ?? ""} onChange={(event) => onChange({ selections: { ...line.selections, [option.name]: event.target.value } })} className="h-11 w-full rounded-[10px] border border-muted bg-bg px-3 text-[16px] text-ink">
                {option.values.map((value) => <option key={value} value={value}>{value}{optionValueMissing(product, line.selections, option.name, value) ? " (байхгүй)" : ""}</option>)}
              </select>
            </label>
          ))}
        </div>
      )}
      <div className="mt-2.5 flex items-center justify-between gap-3">
        <div role="group" aria-label={`${product.name} тоо`} className="inline-flex items-center overflow-hidden rounded-[12px] border border-muted bg-bg">
          <Pressable aria-label="Хасах" disabled={line.qty <= 1} onClick={() => onChange({ qty: line.qty - 1 })} className={step}>−</Pressable>
          <Input className="tnum w-11! rounded-none! border-0! px-0! text-center font-bold" aria-label={`${product.name} ширхэг`} inputMode="numeric" value={String(line.qty)} onChange={(value) => { const qty = parseWholeQuantity(value, MAX_QTY, false); if (qty != null) onChange({ qty }); }} />
          <Pressable aria-label="Нэмэх" disabled={line.qty >= MAX_QTY} onClick={() => onChange({ qty: line.qty + 1 })} className={step}>+</Pressable>
        </div>
        <span className="tnum text-[17px] font-bold">{money(priceOf(line) * line.qty)}</span>
      </div>
      {problem && <p role="alert" className="mt-2 mb-0 text-[15px] font-semibold text-danger">{problem}</p>}
    </li>
  );
}
