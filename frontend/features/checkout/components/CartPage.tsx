"use client";

import Link from "next/link";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, buttonClass, ChoiceCard, Empty, ErrorNote, LinkButton, LinkPending, Notice, Skeleton, Textarea } from "@/components/ui";
import { BagIcon, BoxIcon, CheckIcon, TruckIcon } from "@/components/ui/icons";
import { PhoneAuthForm } from "@/features/auth/components/PhoneAuthForm";
import { api } from "@/lib/api";
import { useCart, type CartLine } from "@/lib/cart";
import { patchCheckoutDraft, readCheckoutDraft } from "@/lib/checkoutDraft";
import { money, phoneLabel, rangeLabel } from "@/lib/format";
import { leasingChoiceHint, leasingFeeOf } from "@/lib/leasing";
import { useSession } from "@/lib/session";
import { LEAD_TIME } from "@/lib/shopFacts";
import type { Me, Store } from "@/types";
import { useCartRefresh } from "../useCartRefresh";
import { useCheckout } from "../useCheckout";
import { CartRow } from "./CartRow";

const WRAP = "mx-auto w-full max-w-[1200px] lg:px-6";
/** Утсанд хэсгүүдийг өргөн зурвас, компьютерт нарийн зураас тусгаарлана. */
const SECTION = "border-t-8 border-surface-2 px-4 py-5 first:border-t-0 lg:border-t lg:border-line lg:px-0 lg:py-7 lg:first:pt-0";

export function CartPage() {
  const cart = useCart();
  const { me, loading } = useSession();
  const checkout = useCheckout(useCartRefresh());
  if (!cart.ready) return <CartFrame><CartSkeleton /></CartFrame>;
  // Захиалга үүсгээд хуудас солигдож байхад ч сагс хэвээр: төлбөр орсны дараа л хоосорно.
  if (cart.lines.length === 0) return <EmptyCart me={me} />;
  return (
    <CartFrame>
      <div className="lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
        <div>
          <CartLines onChange={checkout.clearError} />
          <section className={SECTION}>
            <Title>Захиалагч</Title>
            {me ? <Customer key={me.id} me={me} /> : loading ? <Skeleton className="h-[52px] w-full" /> : <PhoneAuthForm />}
          </section>
        </div>
        {me && <Payment key={me.id} me={me} checkout={checkout} />}
      </div>
    </CartFrame>
  );
}

const Title = ({ children }: { children: ReactNode }) => <h2 className="m-0 mb-3.5 text-[20px] leading-tight font-bold text-secondary lg:text-[24px]">{children}</h2>;

function CartFrame({ children }: { children: ReactNode }) {
  return (
    <div className={`${WRAP} pb-44 lg:pt-11 lg:pb-20`}>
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

function EmptyCart({ me }: { me: Me | null }) {
  const pending = me ? readCheckoutDraft(me.id).pendingOrderCode : "";
  return (
    <div className="mx-auto w-full max-w-[560px] px-4 py-10 lg:py-16">
      <Empty icon={<BagIcon />} title="Сагс хоосон байна">
        Таалагдсан бараагаа нэмээрэй.
        <Link href="/" className={`${buttonClass({ size: "bar" })} mt-3`}>
          Бараа үзэх
          <LinkPending />
        </Link>
      </Empty>
      {pending && <PendingOrder code={pending} />}
    </div>
  );
}

const etaOf = (line: CartLine) => (line.arriveFrom ? `${rangeLabel(line.arriveFrom, line.arriveTo || line.arriveFrom)}-нд ирнэ` : `${LEAD_TIME} ирнэ`);

function CartLines({ onChange }: { onChange: () => void }) {
  const cart = useCart();
  const groups = useMemo(() => {
    const rows = cart.lines.map((line, index) => ({ line, index }));
    return [
      { key: "order", title: "Захиалгын бараа", icon: <TruckIcon />, tone: "text-secondary", rows: rows.filter(({ line }) => line.type !== "ready") },
      { key: "ready", title: "Бэлэн бараа", icon: <BoxIcon />, tone: "text-ok", rows: rows.filter(({ line }) => line.type === "ready") },
    ].filter((group) => group.rows.length > 0);
  }, [cart.lines]);
  return groups.map((group) => {
    const etas = group.key === "order" ? [...new Set(group.rows.map(({ line }) => etaOf(line)))] : ["Төлсний дараа шууд авч болно"];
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
          {group.rows.map(({ line, index }) => (
            <CartRow
              key={`${line.productId}-${JSON.stringify(line.selections)}`}
              line={line}
              note={etas.length > 1 ? etaOf(line) : undefined}
              onQty={(qty) => { onChange(); cart.setQty(index, qty); }}
              onRemove={() => { onChange(); cart.remove(index); }}
            />
          ))}
        </ul>
      </section>
    );
  });
}

function Customer({ me }: { me: Me }) {
  const { signOut } = useSession();
  const [note, setNote] = useState(() => readCheckoutDraft(me.id).note);
  return (
    <div className="flex flex-col gap-4 lg:grid lg:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <span className="hidden text-[15px] font-semibold lg:block">Утас</span>
        <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 rounded-[12px] bg-surface-2 px-4 py-1.5">
          <span className="tnum text-[17px] font-semibold">{phoneLabel(me.phone)}</span>
          {me.phone && <span className="flex items-center gap-1 text-[14px] font-semibold text-ok [&>svg]:size-[18px]"><CheckIcon />Баталгаажсан</span>}
        </div>
        <LinkButton onClick={signOut} className="w-fit py-1 text-[15px]">Өөр дугаараар нэвтрэх</LinkButton>
      </div>
      <label className="flex flex-col gap-1.5">
        <span className="text-[15px] font-semibold">Тэмдэглэл <span className="font-normal text-ink-2">(заавал биш)</span></span>
        {/* Бичих бүрд хадгална: сүлжээ тасарсан, хуудас дахин ачаалсан ч алга болохгүй. */}
        <Textarea value={note} rows={2} placeholder="Жишээ: орой 6 цагаас хойш залгана уу" onChange={(value) => { setNote(value); patchCheckoutDraft(me.id, { note: value }); }} />
      </label>
    </div>
  );
}

const PendingOrder = ({ code }: { code: string }) => (
  <Notice
    tone="warn"
    title={<span className="tnum">{code} захиалга төлбөрөө хүлээж байна</span>}
    action={<Link href={`/success/${code}`} className={buttonClass({ variant: "outline", size: "sm" })}>Захиалгаа харах<LinkPending /></Link>}
  >
    Дахин захиалахгүй, энэ захиалгаа төлнө. Сагсандаа хийсэн өөрчлөлт түүнд орохгүй.
  </Notice>
);

function Payment({ me, checkout }: { me: Me; checkout: ReturnType<typeof useCheckout> }) {
  const cart = useCart();
  const { busy, error, canChooseLeasing, placeOrder } = checkout;
  const [draft] = useState(() => readCheckoutDraft(me.id));
  const pending = draft.pendingOrderCode;
  const [wantLeasing, setWantLeasing] = useState(draft.payMethod === "leasing");
  const [store, setStore] = useState<Store | null>(null);
  useEffect(() => {
    api.store().then(setStore, () => undefined);
  }, []);

  const leasing = canChooseLeasing && wantLeasing;
  const sumOf = (lines: CartLine[]) => lines.reduce((sum, line) => sum + line.price * line.qty, 0);
  const owned = cart.lines.filter((line) => line.ownerKind === "LEASING");
  const shopTotal = sumOf(cart.lines) - sumOf(owned);
  const fee = store ? leasingFeeOf(shopTotal, store.leasing?.feeTiers) : 0;
  const showsFee = leasing && fee > 0;

  return (
    <section className="border-t-8 border-surface-2 px-4 py-5 lg:sticky lg:top-6 lg:rounded-[22px] lg:border-0 lg:bg-surface lg:p-[26px]">
      {canChooseLeasing && (
        <>
          <Title>Төлбөрийн хэлбэр</Title>
          <div className="flex flex-col gap-2.5">
            <ChoiceCard selected={!leasing} onSelect={() => setWantLeasing(false)} disabled={busy} title="QPay-ээр төлөх">Барааны үнийг одоо бүрэн төлнө.</ChoiceCard>
            <ChoiceCard selected={leasing} onSelect={() => setWantLeasing(true)} disabled={busy} title="Лизингээр авах">{leasingChoiceHint(shopTotal, store?.leasing)}</ChoiceCard>
          </div>
        </>
      )}
      {owned.length > 0 && (
        <p className="mt-4 mb-0 text-[15px] leading-[1.5] text-ink-2">
          {shopTotal > 0
            ? `Лизингийн бэлэн бараа (${money(sumOf(owned))}) тусдаа захиалга болж, тусдаа төлөгдөнө. Мөнгө нь тухайн эзний дансанд орно.`
            : "Эзэмшигч бүрээр тусдаа захиалга болно. Мөнгө нь тухайн эзний дансанд орно."}
        </p>
      )}
      {pending && <div className="mt-4"><PendingOrder code={pending} /></div>}

      <div
        data-bottom-bar
        className="page-bar fixed inset-x-0 bottom-0 z-20 flex flex-col gap-3 border-t border-line bg-bg px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] lg:static lg:mt-6 lg:gap-4 lg:bg-transparent lg:p-0 lg:pt-5"
      >
        {error && <ErrorNote>{error}</ErrorNote>}
        <dl className="tnum m-0 flex flex-col gap-1.5">
          {showsFee && <Sum label="Барааны үнэ, дараа хувааж төлнө" value={money(shopTotal)} />}
          <div className="hidden lg:block"><Sum label="Карго" value="Ирсний дараа бодогдоно" /></div>
          <div className="flex items-baseline justify-between gap-3">
            <dt className="text-[16px] font-bold lg:text-[18px]">{showsFee ? "Одоо төлөх" : <>Нийт <span className="font-normal text-ink-2 lg:hidden">+ карго</span></>}</dt>
            <dd className="m-0 text-[27px] leading-tight font-extrabold tracking-[-0.03em] text-secondary lg:text-[36px]">{money(showsFee ? fee + sumOf(owned) : cart.subtotal)}</dd>
          </div>
        </dl>
        <Button full size="bar" busyText={pending ? "Төлбөр рүү орж байна…" : "Захиалга үүсгэж байна…"} onClick={() => placeOrder(leasing)}>
          {pending ? "Төлбөрөө үргэлжлүүлэх" : "Захиалаад төлөх"}
        </Button>
      </div>
    </section>
  );
}

const Sum = ({ label, value }: { label: string; value: string }) => (
  <div className="flex items-baseline justify-between gap-3 text-[15px] lg:text-[16px]"><dt className="text-ink-2">{label}</dt><dd className="m-0 font-semibold">{value}</dd></div>
);
