"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button, buttonClass, ChoiceCard, Empty, ErrorNote, LinkButton, LinkPending, Notice, Skeleton, Textarea } from "@/components/ui";
import { BagIcon, BoxIcon, CheckIcon, TruckIcon } from "@/components/ui/icons";
import { SignIn } from "@/features/auth/components/SignIn";
import { api } from "@/lib/api";
import { useCart, type CartLine } from "@/lib/cart";
import { patchCheckoutDraft, readCheckoutDraft } from "@/lib/checkoutDraft";
import { money, phoneLabel, rangeLabel } from "@/lib/format";
import { leasingChoiceHint, leasingFeeOf } from "@/lib/leasing";
import { isNamed, useSession } from "@/lib/session";
import { LEAD_TIME } from "@/lib/shopFacts";
import type { Me, Store } from "@/types";
import { useCartRefresh } from "../useCartRefresh";
import { useCheckout } from "../useCheckout";
import { heldBy, payable } from "../orderState";
import { isSkipped } from "../savedLines";
import { CartRow } from "./CartRow";
import { UnpaidOrders } from "./UnpaidOrders";

type Checkout = ReturnType<typeof useCheckout>;

const WRAP = "mx-auto w-full max-w-[1200px] lg:px-6";
/** Утсанд хэсгүүдийг өргөн зурвас, компьютерт нарийн зураас тусгаарлана. */
const SECTION = "border-t-8 border-surface-2 px-4 py-5 first:border-t-0 lg:border-t lg:border-line lg:px-0 lg:py-7 lg:first:pt-0";

export function CartPage() {
  const cart = useCart();
  const { me, loading } = useSession();
  const checkout = useCheckout(useCartRefresh());
  const { lines, orders } = checkout;
  if (!cart.ready || (lines.length === 0 && (loading || (!checkout.loaded && !checkout.loadError)))) return <CartFrame><CartSkeleton /></CartFrame>;
  if (lines.length === 0 && orders.length === 0 && !checkout.busy) return <EmptyCart signedIn={isNamed(me)} error={checkout.loadError} onRetry={checkout.reload} />;
  return (
    <CartFrame>
      <div className="lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
        <div>
          <CartLines checkout={checkout} />
          {checkout.loadError && <div className={SECTION}><ErrorNote onRetry={checkout.reload}>{checkout.loadError}</ErrorNote></div>}
          {orders.length > 0 && <UnpaidOrders orders={orders} busy={checkout.busy || checkout.changing !== null} changing={checkout.changing} onChange={checkout.change} onRemove={checkout.remove} />}
          <section className={SECTION}>
            <Title>Захиалагч</Title>
            {isNamed(me) ? <Customer key={`${me.id}-${checkout.noteVersion}`} me={me} withNote={lines.length > 0} /> : loading ? <Skeleton className="h-[52px] w-full" /> : <SignIn small />}
          </section>
        </div>
        {isNamed(me) && <Payment key={me.id} me={me} checkout={checkout} />}
      </div>
    </CartFrame>
  );
}

const Title = ({ children }: { children: ReactNode }) => <h2 className="m-0 mb-3.5 text-[20px] leading-tight font-bold text-secondary lg:text-[24px]">{children}</h2>;

function CartFrame({ children }: { children: ReactNode }) {
  return (
    <div className={`${WRAP} pb-[calc(var(--cart-bar,11rem)+1.5rem)] lg:pt-11 lg:pb-20`}>
      <h1 className="m-0 px-4 pt-[18px] pb-1.5 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-secondary lg:px-0 lg:pt-0 lg:pb-5 lg:text-[44px]">Сагс</h1>
      {children}
    </div>
  );
}

const CartSkeleton = () => (
  <div aria-hidden className="px-4 pt-3.5 lg:px-0">
    <Skeleton className="h-11 w-56" />
    {[0, 1].map((i) => (
      <div key={i} className="grid grid-cols-[92px_minmax(0,1fr)] gap-3.5 py-4">
        <Skeleton className="size-[92px]" />
        <div className="flex flex-col gap-2"><Skeleton className="h-5 w-3/4" /><Skeleton className="h-4 w-1/2" /><Skeleton className="mt-1 h-11 w-36" /></div>
      </div>
    ))}
  </div>
);

function EmptyCart({ signedIn, error, onRetry }: { signedIn: boolean; error: string | null; onRetry: () => unknown }) {
  const [signing, setSigning] = useState(false);
  return (
    <div className="mx-auto w-full max-w-[560px] px-4 py-10 lg:py-16">
      {error && <div className="mb-5"><ErrorNote onRetry={onRetry}>{error}</ErrorNote></div>}
      <Empty icon={<BagIcon />} title="Сагс хоосон байна">
        Таалагдсан бараагаа нэмээрэй.
        <Link href="/" className={`${buttonClass({ size: "bar" })} mt-3`}>
          Бараа үзэх
          <LinkPending />
        </Link>
      </Empty>
      {!signedIn && (
        <div className="mt-6 border-t border-line pt-5">
          <p className="mt-0 mb-2 text-center text-[16px] leading-[1.5] text-ink-2">Өөр утас, компьютероос захиалсан, төлөөгүй бараа нэвтэрмэгц энд гарна.</p>
          {signing ? <SignIn small /> : <Button full variant="outline" size="bar" onClick={() => setSigning(true)}>Нэвтрэх</Button>}
        </div>
      )}
    </div>
  );
}

const etaOf = (line: CartLine) => (line.arriveFrom ? `${rangeLabel(line.arriveFrom, line.arriveTo || line.arriveFrom)}-нд ирнэ` : `${LEAD_TIME} ирнэ`);

function CartLines({ checkout }: { checkout: Checkout }) {
  const { lines } = checkout;
  const groups = useMemo(() => {
    return [
      { key: "order", title: "Захиалгын бараа", icon: <TruckIcon />, tone: "text-secondary", rows: lines.filter((line) => line.type !== "ready") },
      { key: "ready", title: "Бэлэн бараа", icon: <BoxIcon />, tone: "text-ok", rows: lines.filter((line) => line.type === "ready") },
    ].filter((group) => group.rows.length > 0);
  }, [lines]);
  return groups.map((group) => {
    const etas = group.key === "order" ? [...new Set(group.rows.map(etaOf))] : ["Төлсний дараа шууд авч болно"];
    return (
      <section key={group.key} className={`${SECTION} pb-1! lg:pb-2!`}>
        <div className={`flex items-center gap-2.5 ${group.tone}`}>
          {group.icon}
          <div>
            <h2 className="m-0 text-[17px] leading-[1.2] font-bold">{group.title}</h2>
            {etas.length === 1 && <div className="tnum text-[14px] text-ink-2">{etas[0]}</div>}
          </div>
        </div>
        <ul className="m-0 list-none p-0">
          {group.rows.map((line) => (
            <CartRow
              key={`${line.productId}-${JSON.stringify(line.selections)}`}
              line={line}
              note={etas.length > 1 ? etaOf(line) : undefined}
              held={heldBy(line, checkout.orders)}
              onQty={(qty) => checkout.setQty(line, qty)}
              onRemove={() => checkout.removeLine(line)}
            />
          ))}
        </ul>
      </section>
    );
  });
}

function Customer({ me, withNote }: { me: Me; /** Захиалгад үүссэн бараанд тэмдэглэл нэмэгдэхгүй. */ withNote: boolean }) {
  const { signOut } = useSession();
  const [note, setNote] = useState(() => readCheckoutDraft(me.id).note);
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <span className="hidden text-[15px] font-semibold lg:block">Утас</span>
        <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 rounded-[12px] bg-surface-2 px-4 py-1.5">
          <span className="tnum text-[17px] font-semibold">{phoneLabel(me.phone)}</span>
          {me.phone && <span className="flex items-center gap-1 text-[14px] font-semibold text-ok [&>svg]:size-[18px]"><CheckIcon />Нэвтэрсэн</span>}
        </div>
        <LinkButton onClick={signOut} className="w-fit py-1 text-[15px]">Өөр дугаараар нэвтрэх</LinkButton>
      </div>
      {withNote && <label className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold">Тэмдэглэл <span className="font-normal text-ink-2">(заавал биш)</span></span>
        {/* Бичих бүрд хадгална: сүлжээ тасарсан, хуудас дахин ачаалсан ч алга болохгүй. */}
        <Textarea value={note} rows={2} placeholder="Жишээ: орой 6 цагаас хойш залгана уу" onChange={(value) => { setNote(value); patchCheckoutDraft(me.id, { note: value }); }} />
      </label>}
    </div>
  );
}

const PAY_METHOD = "pay-method";
const showPayMethod = () => {
  const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const section = document.getElementById(PAY_METHOD);
  section?.scrollIntoView({ block: "start", behavior: calm ? "auto" : "smooth" });
  section?.focus({ preventScroll: true });
};

const SETTLE_MS = 600;
/**
 * Хариу ирэхэд товч яг байрандаа өөр товчоор солигддог: хурууны дараагийн товшилт түүнийг уншаагүй байхад дарна.
 * Солигдсоны дараа хором хүлээлгэнэ. Хуудас анх нээгдэхэд хүлээхгүй.
 */
function useSettled(shown: string): boolean {
  const [now, setNow] = useState({ shown, settled: true });
  // Солигдох бүрд шинээр тоолно: А → Б → А хурдан солигдсон ч.
  if (now.shown !== shown) setNow({ shown, settled: false });
  useEffect(() => {
    if (now.settled) return;
    const timer = setTimeout(() => setNow({ ...now, settled: true }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [now]);
  return now.settled && now.shown === shown;
}

function Payment({ me, checkout }: { me: Me; checkout: Checkout }) {
  const { busy, note, canChooseLeasing, loaded, submit, wasLeasing } = checkout, lines = checkout.lines.filter((line) => !isSkipped(line));
  /** Өөрөө сонгосон хэлбэр. Сонгоогүй бол төлөөгүй захиалга бүр өөрийнхөөрөө үлдэнэ. */
  const [chosen, setChosen] = useState<boolean | null>(() => { const saved = readCheckoutDraft(me.id).payMethod; return saved && saved === "leasing"; });
  const [store, setStore] = useState<Store | null>(null);
  useEffect(() => {
    api.store().then(setStore, () => undefined);
  }, []);

  // Самбарын өндөр мэдэгдэл, хоёр товчтой үед өсдөг: доорх сонголт түүний ард үлдэхгүй.
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--cart-bar", `${bar.current?.offsetHeight ?? 0}px`));
    if (bar.current) observer.observe(bar.current);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--cart-bar");
    };
  }, []);

  const open = payable(checkout.orders), switchable = open.filter((order) => order.canSwitch);
  const byDefault = (lines.length > 0 && wasLeasing) || (lines.length === 0 && switchable.length > 0 && switchable.every((order) => order.isLeasing));
  const leasing = canChooseLeasing && (chosen ?? byDefault);
  const choose = (next: boolean) => { setChosen(next); patchCheckoutDraft(me.id, { payMethod: next ? "leasing" : "qpay" }); };

  /** Лизингт шимтгэлийг одоо, барааны үнийг дараа. Захиалга бүрийн шимтгэл өөрийнх нь дүнгээс. */
  const split = (subtotal: number) => ({ now: store ? leasingFeeOf(subtotal, store.leasing?.feeTiers) : 0, later: subtotal });
  const lineSum = (rows: CartLine[]) => rows.reduce((sum, line) => sum + line.price * line.qty, 0);
  const ownedTotal = lineSum(lines.filter((line) => line.ownerKind === "LEASING")), shopTotal = lineSum(lines) - ownedTotal;
  const parts = [
    { now: ownedTotal, later: 0 },
    leasing ? split(shopTotal) : { now: shopTotal, later: 0 },
    ...open.map((order) => {
      const asLeasing = order.canSwitch && chosen !== null ? chosen : order.isLeasing;
      return asLeasing === order.isLeasing ? { now: order.payAmount, later: asLeasing ? order.subtotal : 0 } : asLeasing ? split(order.subtotal) : { now: order.subtotal, later: 0 };
    }),
  ];
  const now = parts.reduce((sum, part) => sum + part.now, 0), later = parts.reduce((sum, part) => sum + part.later, 0);
  const leasingBase = shopTotal + switchable.reduce((sum, order) => sum + order.subtotal, 0);
  // Дүн нь солигдох хоромд дарсан товшилт хараагүй дүнгээ төлөхгүй.
  const settled = useSettled(`${loaded}-${now}`);
  const cancelNote = store && store.unpaidCancelHours > 0 && lines.length === 0 ? `${store.unpaidCancelHours} цагийн дотор төлөөгүй бол захиалга цуцлагдаж, бараа сагсандаа үлдэнэ.` : "";

  return (
    <section className="border-t-8 border-surface-2 px-4 py-5 lg:sticky lg:top-6 lg:rounded-[22px] lg:border-0 lg:bg-surface lg:p-[26px]">
      {canChooseLeasing && (
        <div id={PAY_METHOD} tabIndex={-1} className="scroll-mt-4 outline-none">
          <Title>Төлбөрийн хэлбэр</Title>
          <div className="flex flex-col gap-2.5">
            <ChoiceCard selected={!leasing} onSelect={() => choose(false)} disabled={busy} title="Бүтнээр төлөх">Барааны үнийг одоо QPay-ээр бүрэн төлнө.</ChoiceCard>
            <ChoiceCard selected={leasing} onSelect={() => choose(true)} disabled={busy} title="Лизингээр авах">{leasingChoiceHint(leasingBase, store?.leasing)}</ChoiceCard>
          </div>
        </div>
      )}
      {ownedTotal > 0 && (
        <p className="mt-4 mb-0 text-[15px] leading-[1.5] text-ink-2">
          {shopTotal > 0
            ? `Лизингийн бэлэн бараа (${money(ownedTotal)}) тусдаа захиалга болж, тусдаа төлөгдөнө. Мөнгө нь тухайн эзний дансанд орно.`
            : "Эзэмшигч бүрээр тусдаа захиалга болно. Мөнгө нь тухайн эзний дансанд орно."}
        </p>
      )}

      <div
        ref={bar}
        data-bottom-bar
        className="page-bar fixed inset-x-0 bottom-0 z-20 flex flex-col gap-2.5 border-t border-line bg-bg px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:static lg:mt-6 lg:gap-4 lg:bg-transparent lg:p-0 lg:pt-5 lg:first:mt-0 lg:first:border-t-0 lg:first:pt-0"
      >
        {note && <Notice tone={note.tone}>{note.text}</Notice>}
        {cancelNote && !note && open.length > 0 && <p className="tnum m-0 text-[15px] leading-[1.4] text-ink-2">{cancelNote}</p>}
        <dl className="tnum m-0 flex flex-col gap-1.5">
          {later > 0 && <Sum label="Барааны үнэ, дараа хувааж төлнө" value={money(later)} />}
          <div className="hidden lg:block"><Sum label="Карго" value="Ирсний дараа бодогдоно" /></div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[16px] font-bold lg:text-[18px]">
              {later > 0 ? "Одоо төлөх" : <>Нийт <span className="font-normal text-ink-2 lg:hidden">+ карго</span></>}
              {/* Утсанд сонголт нь самбарын доор үлддэг: юугаар төлөхөө мэдэхгүй дарахгүй. */}
              {canChooseLeasing && <LinkButton onClick={showPayMethod} className="mt-0.5 block text-[14px] lg:hidden">Төлбөр: {leasing ? "Лизинг" : "QPay"}</LinkButton>}
            </dt>
            <dd className="m-0 text-[27px] leading-tight font-extrabold tracking-[-0.03em] text-secondary lg:text-[36px]">{money(now)}</dd>
          </div>
        </dl>
        <Button full size="bar" disabled={!loaded || !settled || checkout.changing !== null || now <= 0 || (leasing && !store)} busyText="Төлбөр рүү орж байна…" onClick={() => submit({ leasing, switchTo: chosen, shown: now })}>QPay-ээр төлөх</Button>
      </div>
    </section>
  );
}

const Sum = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-3 text-[15px] lg:text-[16px]"><dt className="text-ink-2">{label}</dt><dd className="m-0 font-semibold">{value}</dd></div>
);
