"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { BackBar, BackLink } from "@/components/layout/BackBar";
import { OrderContact } from "@/components/shop/OrderContact";
import { PickupQrCard } from "@/components/shop/PickupQrCard";
import { Badge, Button, buttonClass, ErrorNote, LinkPending, Notice, ProgressStrip, Skeleton } from "@/components/ui";
import { SignInPage } from "@/features/auth/components/SignIn";
import { placementOf } from "@/features/checkout/orderState";
import { PaymentPanel } from "@/features/payments/components/PaymentPanel";
import { PaySchedule } from "@/features/payments/components/PaySchedule";
import { ApiError } from "@/lib/api";
import { dayLabel, money } from "@/lib/format";
import { itemNeedsFulfilment } from "@/lib/fulfilment";
import { leasingHoldsGoods } from "@/lib/leasing";
import { goodsLabel, orderNames } from "@/lib/orderName";
import { isTrackPaymentOpen, shouldPollPayment } from "@/lib/orderPolling";
import { buildOrderStages } from "@/lib/orderStages";
import type { PollStopReason } from "@/lib/poller";
import { isNamed, useSession } from "@/lib/session";
import { trackedOrderAfterError } from "@/lib/trackedOrders";
import { usePolling } from "@/lib/usePolling";
import type { OrderItem, PublicOrder, Store } from "@/types";
import { GOODS_STEPS } from "../../lib/goods";
import { stepOf } from "../../lib/states";
import { headlineOf, itemHeadline, itemTimeline, STATUS_TONE, timelineOf } from "../../lib/trackView";
import type { CollectMode } from "../../lib/collect";
import { CollectPage } from "../CollectPage";
import { OrderMoney } from "../OrderMoney";
import { DeliveryInfo, PickupInfo, StorageNote } from "./HandoverInfo";
import { OrderedItems } from "./OrderedItems";
import { useTrackShell } from "./TrackShell";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 lg:px-6";
const TITLE = "m-0 text-[20px] leading-tight font-bold text-secondary lg:text-[24px]";

export function TrackPage({ code }: { code: string }) {
  const session = useSession();
  if (session.loading) return <TrackSkeleton />;
  if (!isNamed(session.me)) {
    return (
      <SignInPage back="/t">
        <Notice>Энэ захиалгыг зөвхөн захиалсан хүн харна. Захиалсан дугаараараа нэвтэрнэ үү.</Notice>
      </SignInPage>
    );
  }
  return <TrackDetail key={code} code={code} />;
}

function TrackDetail({ code }: { code: string }) {
  const { store, trackedOrders, syncOrder } = useTrackShell();
  // Профайлын «Авах аргаа сонгох» шууд сонголт руу оруулна.
  const query = useSearchParams(), wantsChoice = query.get("choose") === "1";
  /** «Миний захиалга»-аас нэг бараагаар нь орсон. */
  const wantedItem = query.get("item");
  const [order, setOrder] = useState<PublicOrder | null>(() => trackedOrders.peek(code));
  const [choosing, setChoosing] = useState<CollectMode | null>(wantsChoice ? "new" : null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<PollStopReason | null>(null);
  const [restart, setRestart] = useState(0);
  /** Хугацаа нь болоогүй төлөлтийг хэрэглэгч өөрөө төлж эхэлсэн үеийн дүн: түүнээс хойш л автоматаар шалгана. */
  const [attemptAtPaid, setAttemptAtPaid] = useState<number | null>(null);
  /** Өөрөө авах хүн каргогоо төлөхөөр товч дарсан. Түүнээс өмнө нэхэмжлэл үүсгэхгүй. */
  const [payingPickup, setPayingPickup] = useState(false);
  const mounted = useRef(false);

  const load = useCallback(async () => {
    try {
      const next = await trackedOrders.fetch(code);
      if (!mounted.current) return;
      setOrder(next);
      syncOrder(next);
      setError(null);
    } catch (e) {
      if (!mounted.current) return;
      setOrder((current) => trackedOrderAfterError(current, e));
      setError(e instanceof ApiError ? e.message : "Захиалга ачаалж чадсангүй.");
      throw e;
    }
  }, [code, trackedOrders, syncOrder]);
  const reload = useCallback(() => load().catch(() => undefined), [load]);

  useEffect(() => {
    mounted.current = true;
    void reload();
    return () => {
      mounted.current = false;
    };
  }, [reload]);

  const paid = order?.paidAmount ?? 0;
  const markAttempt = useCallback(() => setAttemptAtPaid(paid), [paid]);
  const unpaid = Boolean(order && store && isTrackPaymentOpen(order));
  const polling = Boolean(order && store && shouldPollPayment(order, { prepayAttemptAtPaid: attemptAtPaid }));
  // Төлбөр бүртгэгдмэгц хуудас өөрөө шинэчлэгдэнэ.
  usePolling(load, 15_000, polling, { restartKey: restart, onStopped: setStopped });

  if (error && !order) {
    return (
      <>
        <BackBar title="Захиалга" href="/t" />
        <div className={`${WRAP} py-4 lg:py-11`}>
          <ErrorNote onRetry={reload}>{error}</ErrorNote>
          <Link href="/t" className={`${buttonClass({ variant: "outline", size: "bar" })} mt-4`}>Миний захиалга<LinkPending /></Link>
        </div>
      </>
    );
  }
  if (!order) return <TrackSkeleton />;

  const hold = leasingHoldsGoods(order);
  const goodsReady = order.canChooseFulfilment || order.items.some(itemNeedsFulfilment);
  const canChoose = goodsReady && !hold;
  const choose = (mode: CollectMode | null) => { setChoosing(mode); window.scrollTo(0, 0); };
  if (choosing && (canChoose || (order.canRechoose && !hold))) {
    return <CollectPage code={order.code} mode={choosing} onBack={() => { choose(null); void reload(); }} onDone={() => { choose(null); return reload(); }} />;
  }

  const pickupDue = unpaid && !hold && !order.isLeasing && order.fulfilment === "PICKUP" && order.paidAmount - order.refundedAmount >= order.subtotal;
  const payment = pickupDue && !payingPickup ? (
    <section className="flex flex-wrap items-center justify-between gap-4 rounded-[18px] border border-warn-bd bg-warn-bg p-[18px]">
      <div className="min-w-0 flex-[1_1_260px]">
        <div className="tnum text-[19px] leading-tight font-bold text-warn">Үлдэгдэл {money(order.dueAmount)}</div>
        <div className="mt-1 text-[16px]">Карго, хураамжаа QPay-ээр төлнө, эсвэл дэлгүүрт карт, бэлнээр төлж болно. Төлсний дараа бараагаа авна.</div>
      </div>
      <Button size="bar" onClick={() => setPayingPickup(true)} className="w-full sm:w-auto">QPay-ээр төлөх</Button>
    </section>
  ) : (unpaid || hold) && store && (
    <PaymentPanel
      order={order}
      store={store}
      onClaimed={reload}
      onPayAttempt={markAttempt}
      stopped={stopped === "max_duration" && polling}
      onCheck={() => {
        setStopped(null);
        setRestart((n) => n + 1);
      }}
    />
  );
  const focus = wantedItem ? order.items.find((item) => item.id === wantedItem) : undefined;
  return <Tracked order={order} focus={focus} store={store} payment={payment} onChoose={canChoose ? () => choose("new") : undefined} onChange={order.canRechoose && !hold ? () => choose("change") : undefined} />;
}

function Tracked({ order, focus, store, payment, onChoose, onChange }: { order: PublicOrder; /** Дарсан бараа: гарчиг, явц нь үүнийх. */ focus?: OrderItem; store: Store | null; payment: ReactNode; onChoose?: () => void; /** Сонгосон аргаа солих: жолоочид өгөөгүй үед. */ onChange?: () => void }) {
  const { title, detail } = focus ? itemHeadline(order, focus) : headlineOf(order);
  const name = focus?.name ?? goodsLabel(order), others = focus ? order.items.filter((item) => item !== focus) : [];
  const stages = order.nextAction?.progress?.length ? order.nextAction.progress : buildOrderStages(order.status);
  const next = order.nextAction;
  // Хүргүүлэхээ болиод өөрөө авахаар сольсон бол өмнөх хүргэлт харагдахгүй.
  const delivers = Boolean(order.delivery && (order.deliveries?.length || order.fulfilment === "DELIVERY"));
  const plan = order.status === "CANCELLED" ? null : order.payPlan;
  const waiting = order.status !== "CANCELLED" && order.status !== "HANDED_OVER" && order.items.every((item) => item.cancelled || item.itemStatus === "waiting");
  return (
    <article>
      <header className="bg-primary-soft text-secondary">
        <div className="flex items-center gap-1 py-2.5 pr-4 pl-2 md:hidden"><BackLink href="/t" /><span className="min-w-0 truncate text-[17px] font-bold">{name}</span></div>
        <div className={`${WRAP} px-5 pt-2.5 pb-[30px] lg:pt-9 lg:pb-12`}>
          <div className="hidden text-[20px] font-bold wrap-anywhere md:block">{name}</div>
          <h1 className="m-0 text-[34px] leading-[1.1] font-extrabold tracking-[-0.03em] md:mt-3 lg:text-[56px]">{title}</h1>
          <p className="tnum mt-2.5 mb-0 max-w-[60ch] text-[18px] leading-[1.4] text-ink-2 lg:text-[20px]">{detail}</p>
          <div className="mt-3.5 flex flex-wrap items-center gap-2">
            {order.isLeasing && <Badge tone="brand">Лизинг</Badge>}
            <span className="tnum text-[15px] text-ink-2">{dayLabel(order.createdAt)}-нд захиалсан</span>
          </div>
        </div>
      </header>

      <div className={`${WRAP} flex flex-col gap-8 pt-6 pb-10 lg:gap-11 lg:pt-10 lg:pb-20`}>
        {focus?.states ? !focus.cancelled && order.status !== "CANCELLED" && <ProgressStrip steps={GOODS_STEPS} current={stepOf(focus.states) - 1} />
          : order.status !== "CANCELLED" && <ProgressStrip steps={stages.map((stage) => stage.label)} current={stages.filter((stage) => stage.reached).length - 1} />}

        {onChoose && (
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-[18px] border border-ok bg-ok-bg p-[18px]">
            <div className="min-w-0 flex-[1_1_260px]">
              <div className="text-[19px] leading-tight font-bold text-ok">{order.items.some((item) => item.fulfilment) ? "Үлдсэн бараагаа авна уу" : "Бараагаа яаж авах вэ?"}</div>
              <div className="mt-1 text-[16px]">Дэлгүүрээс өөрөө авах, эсвэл хүргүүлэхээ сонгоно.</div>
            </div>
            <Button size="bar" onClick={onChoose} className="w-full sm:w-auto">Авах аргаа сонгох</Button>
          </section>
        )}
        {next?.pickupQr && <PickupQrCard value={next.pickupQr} />}
        {plan && payment ? (
          <div className="grid gap-9 lg:grid-cols-2 lg:items-start lg:gap-14">
            <div className="lg:order-last">{payment}</div>
            <PaySchedule plan={plan} />
          </div>
        ) : payment}

        <div className="grid gap-9 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-x-14">
          <div className="flex flex-col gap-9">
            {delivers && <DeliveryInfo order={order} busy={store?.deliveryBusy} onChange={onChange} />}
            {plan && !payment && <PaySchedule plan={plan} />}
            <section>
              <h2 className={`${TITLE} mb-4`}>Явц</h2>
              <ol className="m-0 flex list-none flex-col gap-[18px] p-0">
                {(focus?.states && order.items.length > 1 ? itemTimeline(order, focus) : timelineOf(order)).map((step) => (
                  <li key={step.key} aria-current={step.state === "current" ? "step" : undefined} className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-start gap-3">
                    <span aria-hidden className={`slant-mark h-6 w-[18px] ${step.state === "current" ? "bg-secondary" : step.state === "done" ? "bg-primary" : "bg-[#d6d3d1]"}`} />
                    <span className={`text-[16px] ${step.state === "current" ? "font-bold" : step.state === "done" ? "font-medium" : "font-medium text-ink-2"}`}>{step.label}</span>
                    <span className="tnum text-right text-[14px] leading-6 text-ink-2">{step.when}</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>

          <section className="lg:col-start-2 lg:row-span-2 lg:row-start-1">
            <h2 className={`${TITLE} mb-2`}>Захиалсан бараа</h2>
            <OrderedItems order={order} items={focus ? [focus] : order.items} />
            {others.length > 0 && <><h3 className="mt-6 mb-2 text-[17px] font-bold">Хамт захиалсан бараа</h3><OrderedItems order={order} items={others} /></>}
            <div className="pt-5"><OrderMoney order={order} /></div>
          </section>

          <div className="flex flex-col gap-9 empty:hidden">
            <PickupInfo order={order} store={store} onChange={delivers ? undefined : onChange} />
            <StorageNote order={order} />
            {waiting && store && (
              <section className="rounded-[20px] bg-primary-soft p-5">
                <h2 className={TITLE}>Бараа ирэхэд</h2>
                <p className="tnum mt-2 mb-0 text-[16px] leading-[1.5] text-ink-2">
                  Дэлгүүрээс өөрөө авах, эсвэл гэртээ хүргүүлэхээ энд сонгоно.{store.storageFeePerDay > 0 && ` ${store.storageFreeDays} хоног үнэгүй хадгална.`}
                </p>
              </section>
            )}
            <OrderContact order={order} hours={store?.workHours} />
          </div>
        </div>
        <OtherOrders current={order.code} />
      </div>
    </article>
  );
}

/** Өөр захиалга руу шилжих. Дээр нь очиход урьдчилж татна. */
function OtherOrders({ current }: { current: string }) {
  const { myOrders, trackedOrders } = useTrackShell();
  // Төлөөгүй захиалга зөвхөн сагсанд.
  const others = myOrders.filter((order) => order.code !== current && (placementOf(order) === "placed" || order.paidAmount > 0) && !(order.status === "NEW" && placementOf(order) === "unpaid"));
  if (others.length === 0) return null;
  const names = orderNames(others);
  return (
    <section className="border-t border-line pt-7">
      <h2 className={`${TITLE} mb-3`}>Бусад захиалга</h2>
      <div className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 lg:mx-0 lg:flex-wrap lg:px-0">
        {others.map((order) => (
          <Link
            key={order.code}
            href={`/t/${order.code}`}
            prefetch={false}
            onPointerEnter={() => trackedOrders.prefetch(order.code)}
            onFocus={() => trackedOrders.prefetch(order.code)}
            className="press relative flex shrink-0 flex-col gap-1.5 rounded-[14px] border border-[#d6d3d1] bg-bg px-4 py-3 text-ink no-underline active:bg-primary-soft"
          >
            <span className="tnum max-w-[240px] text-[16px] leading-[1.3] font-semibold wrap-anywhere">{names.get(order.code)}</span>
            <Badge tone={STATUS_TONE[order.status]}>{order.statusLabel}</Badge>
            <span className="tnum text-[14px] text-ink-2">{order.dueAmount > 0 ? `${money(order.dueAmount)} төлөх` : money(order.subtotal)}</span>
            <LinkPending />
          </Link>
        ))}
      </div>
    </section>
  );
}

export function TrackSkeleton() {
  return (
    <div role="status" aria-label="Ачаалж байна">
      <div className="bg-primary-soft">
        <div className="flex items-center justify-between py-2.5 pr-4 pl-2 md:hidden"><BackLink href="/t" /><Skeleton className="mr-2 h-5 w-36 bg-bg!" /></div>
        <div className={`${WRAP} px-5 pt-2.5 pb-[30px] lg:pt-9 lg:pb-12`}>
          <Skeleton className="hidden h-6 w-48 bg-bg! md:block" />
          <Skeleton className="h-10 w-64 bg-bg! md:mt-4 lg:h-14 lg:w-96" />
          <Skeleton className="mt-3 h-12 w-full max-w-[420px] bg-bg! lg:h-7" />
        </div>
      </div>
      <div className={`${WRAP} flex flex-col gap-7 pt-6 pb-10 lg:pt-10`}>
        <Skeleton className="h-12 w-full" />
        <Skeleton className="h-52 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    </div>
  );
}
