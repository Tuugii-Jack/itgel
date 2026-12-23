"use client";

import { deferEffect } from "@/lib/deferEffect";
import Link from "next/link";
import { use, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { PhoneAuthForm } from "@/features/auth/components/PhoneAuthForm";
import { PaymentPanel } from "@/features/payments/components/PaymentPanel";
import { OrderContactCard } from "@/components/shop/OrderContactCard";
import { Qr } from "@/components/Qr";
import { Button, Card, ErrorNote, Skeleton, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { money, phoneLabel, rangeLabel } from "@/lib/format";
import { formatSelections } from "@/lib/options";
import { awaitingPayment } from "@/lib/payment";
import { orderAccruesStorage } from "@/lib/fulfilment";
import { PollRetryNote } from "@/components/PollRetryNote";
import { useSession } from "@/lib/session";
import { useCart } from "@/lib/cart";
import { clearCheckoutIdempotencyKey } from "@/lib/checkoutIdempotency";
import { consumeCheckoutPending, patchCheckoutDraft } from "@/lib/checkoutDraft";
import { shouldPollSuccess } from "@/lib/orderPolling";
import { usePolling } from "@/lib/usePolling";
import {
  leasingFeeCaption,
  formatLeasingPercent,
  leasingFeePercentOf,
  leasingFeeHold,
} from "@/lib/leasing";
import { LeasingPaySchedule } from "@/components/LeasingPaySchedule";
import type { PublicOrder, Store } from "@/types";
import type { PollStopReason } from "@/lib/poller";

/**
 * 04 Захиалга амжилттай — дизайны хоёр төлөв.
 *
 * Хүлээгдэж буй: QPay QR.
 * Баталгаажсан: ногоон тэмдэг, код, QR, хураангуй.
 */
export default function SuccessPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const alsoParam = useSearchParams().get("also") ?? "";
  const alsoCodes = useMemo(
    () =>
      alsoParam
        .split(",")
        .map((value) => value.trim())
        .filter(Boolean),
    [alsoParam],
  );
  const session = useSession();
  const cart = useCart();
  const [order, setOrder] = useState<PublicOrder | null>(null);
  const [extraOrders, setExtraOrders] = useState<PublicOrder[]>([]);
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pollStopped, setPollStopped] = useState<PollStopReason | null>(null);
  const [pollRestart, setPollRestart] = useState(0);
  const hasOrder = useRef(false);
  const origin = useSyncExternalStore(
    () => () => {},
    () => window.location.origin,
    () => "",
  );
  const trackUrl = origin ? `${origin}/t/${code}` : "";

  const loadStore = useCallback(async () => {
    try {
      setStore(await api.store());
    } catch {
      setStore(null);
    }
  }, []);

  const load = useCallback(async () => {
    if (!session.me) return;
    try {
      const extras = alsoCodes.length
        ? (await Promise.all(alsoCodes.map((row) => api.order(row).catch(() => null)))).filter(
            (row): row is PublicOrder => row != null,
          )
        : [];
      const o = await api.order(code);
      hasOrder.current = true;
      setOrder(o);
      setExtraOrders(extras);
      setError(null);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Ачаалж чадсангүй.";
      if (!hasOrder.current) setError(message);
      throw e;
    }
  }, [code, alsoCodes, session.me]);

  useEffect(() => deferEffect(() => { void loadStore(); }), [loadStore]);
  useEffect(() => deferEffect(() => { void load().catch(() => {}); }), [load]);

  const feeHold = Boolean(order && leasingFeeHold(order));
  const extraPending = extraOrders.some(
    (row) =>
      row.status !== "CANCELLED" &&
      (leasingFeeHold(row) ||
        (!row.isLeasing && awaitingPayment(row.paymentState) && row.dueAmount > 0)),
  );
  const pending =
    !!order &&
    order.status !== "CANCELLED" &&
    (feeHold ||
      (!order.isLeasing &&
        awaitingPayment(order.paymentState) &&
        order.dueAmount > 0) ||
      extraPending);
  const polling = shouldPollSuccess(order, extraOrders);

  // Админ төлбөрийг бүртгэмэгц хуудас өөрөө «Баталгаажлаа» болно —
  // хэрэглэгч refresh дарах шаардлагагүй.
  usePolling(load, 10_000, polling, {
    restartKey: pollRestart,
    onStopped: setPollStopped,
  });

  useEffect(() => {
    if (!session.me || !order || pending) return;
    if (consumeCheckoutPending(session.me.id, order.code)) {
      cart.clear();
      clearCheckoutIdempotencyKey();
    }
  }, [session.me, order, pending, cart]);

  function retryPoll() {
    setPollStopped(null);
    setPollRestart((n) => n + 1);
    void load().catch(() => {});
  }

  if (session.loading) {
    return (
      <div className="flex justify-center py-24">
        <Spinner className="text-muted" />
      </div>
    );
  }

  if (!session.me) {
    return (
      <div className="screen">
        <div className="px-4 pt-6 lg:mx-auto lg:max-w-[420px] lg:px-0 lg:pt-10">
          <div className="mb-4 text-[20px] font-medium">Захиалга</div>
          <Card className="flex flex-col gap-3 p-4 lg:p-6">
            <PhoneAuthForm />
          </Card>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="p-4">
        <ErrorNote>{error}</ErrorNote>
      </div>
    );
  }

  if (!order) {
    return (
      <div className="px-4 pt-8 lg:mx-auto lg:max-w-[1000px] lg:px-10">
        <Skeleton className="h-6 w-56" />
        <Skeleton className="mt-3 h-4 w-72" />
        <div className="mt-6 flex flex-col gap-5 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-8">
          <Skeleton className="h-56 w-full rounded-[12px]" />
          <Skeleton className="h-40 w-full rounded-[12px]" />
        </div>
      </div>
    );
  }

  return (
    <div className="screen pb-8">
      {pollStopped === "max_duration" && pending ? (
        <div className="px-4 pt-4 lg:mx-auto lg:max-w-[1000px] lg:px-10">
          <PollRetryNote onCheck={retryPoll} />
        </div>
      ) : null}
      {pending ? (
        <Pending
          order={order}
          extraOrders={extraOrders}
          store={store}
          onClaimed={() => { void load().catch(() => {}); }}
          feeHold={feeHold}
          customerId={session.me.id}
        />
      ) : (
        <Confirmed order={order} extraOrders={extraOrders} store={store} trackUrl={trackUrl} />
      )}
    </div>
  );
}

// ------------------------- Төлбөр хүлээгдэж байна -------------------------

function Pending({
  order,
  extraOrders = [],
  store,
  onClaimed,
  feeHold,
  customerId,
}: {
  order: PublicOrder;
  extraOrders?: PublicOrder[];
  store: Store | null;
  onClaimed: () => void;
  feeHold?: boolean;
  customerId: string;
}) {
  return (
    <div className="px-4 pt-8 lg:mx-auto lg:max-w-[1000px] lg:px-10">
      <Link
        href="/checkout"
        className="text-[13px] text-ink-2 no-underline"
        onClick={() => {
          patchCheckoutDraft(customerId, {
            step: "choose",
            payMethod: order.isLeasing ? "leasing" : "qpay",
          });
        }}
      >
        ← Буцах
      </Link>
      <div className="mt-3 text-[20px] font-medium lg:text-[24px]">
        {feeHold
          ? "Шимтгэл төлнө үү"
          : extraOrders.length > 0
            ? "Тусдаа захиалгын төлбөр"
            : "Төлбөр хүлээгдэж байна"}
      </div>
      <p className="mt-1 mb-0 max-w-[560px] text-[14px] leading-[1.6] text-ink-2">
        {extraOrders.length > 0
          ? "Захиалгыг эзэмшигчээр тусгаарласан. Төлбөрийг тус тусад нь төлнө үү."
          : feeHold
          ? "Лизингийн шимтгэлийг QPay-ээр төлнө. Төлсний дараа захиалга үүснэ."
          : "Төлбөрийн хураангуй, QPay энд байна. Төлсний дараа захиалга баталгаажна."}
      </p>

      <div className="mt-5 flex flex-col gap-5 lg:mt-7 lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-8">
        <div className="flex flex-col gap-5">
          {store ? (
            <>
              <PaymentPanel order={order} store={store} onClaimed={onClaimed} feeHold={feeHold} />
              {extraOrders.map((extra) => (
                <PaymentPanel
                  key={extra.code}
                  order={extra}
                  store={store}
                  onClaimed={onClaimed}
                />
              ))}
            </>
          ) : (
            <Skeleton className="h-56 w-full rounded-[12px]" />
          )}

          <div className="hidden rounded-[12px] border border-line p-5 lg:block">
            <div className="mb-3 text-[15px] font-medium">Захиалгын хураангуй</div>
            <OrderSummary order={order} />
          </div>
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-6">
          <div className="flex flex-col items-center gap-3 pt-1 lg:pt-0">
            {!feeHold && (
              <Link href={`/t/${order.code}`} className="w-full no-underline">
                <Button full size="bar" variant="outline">
                  Захиалгаа хянах
                </Button>
              </Link>
            )}
            {order.contact && (
              <OrderContactCard order={order} shopHours={store?.workHours} />
            )}
            {extraOrders.map((extra) =>
              extra.contact && extra.contact.kind !== order.contact?.kind ? (
                <OrderContactCard key={extra.code} order={extra} shopHours={store?.workHours} />
              ) : null,
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Захиалгын мөрүүд ба нийт дүн — хоёр төлөвт хуваалцана. */
function OrderSummary({ order }: { order: PublicOrder }) {
  const storageFee = orderAccruesStorage(order) ? (order.storageFee ?? 0) : 0;
  return (
    <div className="tnum flex flex-col gap-2.5 text-[14px]">
      {order.items.map((item) => (
        <div key={item.id} className="flex justify-between gap-3 lg:gap-4">
          <span className={`min-w-0 ${item.cancelled ? "text-muted line-through" : "text-ink-2"}`}>
            {item.name}
            {formatSelections(item.selections, item.size, item.color) &&
              ` · ${formatSelections(item.selections, item.size, item.color)}`}
            {item.qty > 1 && ` · ${item.qty} ширхэг`}
          </span>
          <span className={item.cancelled ? "text-muted line-through" : ""}>
            {money(item.total)}
          </span>
        </div>
      ))}
      {order.refundedAmount > 0 && (
        <div className="flex justify-between gap-3">
          <span className="text-ink-2">Буцаасан</span>
          <span>− {money(order.refundedAmount)}</span>
        </div>
      )}
      <div className="h-px bg-line" />
      {order.isLeasing && (order.leasingFee ?? 0) > 0 && (
        <div className="flex justify-between gap-3">
          <span className="text-ink-2">{leasingFeeCaption(order.leasingFee ?? 0, order.subtotal)}</span>
          <span>{money(order.leasingFee ?? 0)}</span>
        </div>
      )}
      {storageFee > 0 && (
        <div className="flex justify-between gap-3">
          <span className="text-ink-2">Агуулахын хураамж</span>
          <span>{money(storageFee)}</span>
        </div>
      )}
      {(order.cargoFee ?? 0) > 0 && (
        <div className="flex justify-between gap-3">
          <span className="text-ink-2">{order.isLeasing ? "Карго — Итгэл" : "Карго"}</span>
          <span>{money(order.cargoFee)}</span>
        </div>
      )}
      {order.dueAmount > 0 ? (
        order.isLeasing ? (
          <>
            <div className="flex justify-between gap-3 text-[14px] text-ink-2">
              <span>Нийт</span>
              <span>
                {money(
                  order.subtotal +
                    (order.leasingFee ?? 0) +
                    storageFee +
                    (order.cargoFee ?? 0),
                )}
              </span>
            </div>
            <div className="flex justify-between gap-3 text-[17px] font-medium">
              <span>
                {!order.leasingFeePaid
                  ? `Одоо төлөх (${formatLeasingPercent(leasingFeePercentOf(order.leasingFee ?? 0, order.subtotal))}%)`
                  : order.payPlan?.overdue
                    ? "Хоцорсон төлөлт"
                    : order.payPlan?.dueToday
                      ? "Өнөөдөр төлөх"
                      : "Дараагийн төлөлт"}
              </span>
              <span>
                {money(
                  !order.leasingFeePaid
                    ? (order.leasingFee ?? 0)
                    : (order.payPlan?.nextAmount ?? order.nextPayAmount ?? order.leasingPrincipalDue ?? order.dueAmount),
                )}
              </span>
            </div>
            {!order.leasingFeePaid && (
              <div className="flex justify-between gap-3 text-[13px] text-ink-2">
                <span>Дараа төлнө (үндсэн 100%)</span>
                <span>{money(order.subtotal)}</span>
              </div>
            )}
          </>
        ) : (
          <div className="flex justify-between gap-3 text-[17px] font-medium">
            <span>Нийт</span>
            <span>
              {money(
                order.subtotal +
                  storageFee +
                  (order.cargoFee ?? 0),
              )}
            </span>
          </div>
        )
      ) : (
        <div className="flex justify-between gap-3 text-[17px] font-medium">
          <span>Төлсөн, бүтнээр</span>
          <span className="text-ok">{money(order.paidAmount - order.refundedAmount)}</span>
        </div>
      )}
    </div>
  );
}

// --------------------------- Төлбөр баталгаажсан ---------------------------

function Confirmed({
  order,
  extraOrders = [],
  store,
  trackUrl,
}: {
  order: PublicOrder;
  extraOrders?: PublicOrder[];
  store: Store | null;
  trackUrl: string;
}) {
  const arrived = order.timeline.find((s) => s.key === "arrived");
  const eta = arrived?.estimatedAt ?? arrived?.at ?? null;
  const inTransit = order.timeline.find((s) => s.key === "in_transit");
  const etaFrom = inTransit?.estimatedAt ?? eta;
  const cancelled = order.status === "CANCELLED";
  const leasingPlaced = Boolean(order.isLeasing && order.leasingFeePaid && !cancelled);
  const title = cancelled
    ? "Захиалга цуцлагдсан"
    : leasingPlaced
      ? "Захиалга үүслээ"
      : "Төлбөр баталгаажлаа";
  const subtitle = cancelled
    ? "Энэ захиалга цуцлагдсан байна."
    : leasingPlaced
      ? order.dueAmount > 0
        ? "Шимтгэл төлөгдлөө. Үлдэгдлийг хуваарийн дагуу төлнө."
        : "Шимтгэл төлөгдлөө. Бараа ирэхэд мэдэгдэнэ."
      : etaFrom && eta
        ? `Барааг ${rangeLabel(etaFrom, eta)}-нд ирнэ. Ирэхэд мэдэгдэнэ.`
        : "Бараа ирэхэд мэдэгдэнэ.";

  return (
    <div className="lg:mx-auto lg:max-w-[1000px] lg:px-10 lg:pt-8">
      {/* Laptop дээр гарчиг зүүн зэрэгцээ */}
      <div className="hidden lg:block">
        <div className="mb-2 flex items-center gap-2.5">
          {cancelled ? (
            <>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#B91C1C" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="10" cy="10" r="8.2" />
                <path d="M7 7 L13 13 M13 7 L7 13" />
              </svg>
              <span className="text-[20px] text-danger">Захиалга цуцлагдсан</span>
            </>
          ) : (
            <>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#15803D" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="10" cy="10" r="8.2" />
                <path d="M6.2 10.2 L8.8 12.8 L13.8 7.6" />
              </svg>
              <span className="text-[20px] text-ok">{title}</span>
            </>
          )}
        </div>
        <div className="mb-7 text-[15px] text-ink-2">
          {subtitle}
        </div>
      </div>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_380px] lg:items-start lg:gap-8">
        <div className="lg:flex lg:flex-col lg:gap-5">

      {/* Мобайл — төвлөрсөн; laptop — QR зүүн, код баруун талд */}
      <div className="flex flex-col items-center gap-4 px-4 pt-8 lg:flex-row lg:items-center lg:gap-7 lg:rounded-[12px] lg:border lg:border-line lg:px-6 lg:py-6 lg:pt-6">
        <div className="flex items-center gap-2 lg:hidden">
          {cancelled ? (
            <>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#B91C1C" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="10" cy="10" r="8.2" />
                <path d="M7 7 L13 13 M13 7 L7 13" />
              </svg>
              <span className="text-[17px] text-danger">Захиалга цуцлагдсан</span>
            </>
          ) : (
            <>
              <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="#15803D" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="10" cy="10" r="8.2" />
                <path d="M6.2 10.2 L8.8 12.8 L13.8 7.6" />
              </svg>
              <span className="text-[17px] text-ok">{title}</span>
            </>
          )}
        </div>

        {/* Laptop дээр QR эхэнд — дизайны дараалал */}
        <div className="order-2 size-40 shrink-0 rounded-[12px] border border-line bg-bg p-2.5 lg:order-1">
          <Qr value={trackUrl || order.code} size={140} />
        </div>

        <div className="order-1 flex items-center gap-2.5 lg:order-2 lg:flex-col lg:items-start lg:gap-2">
          <span className="hidden text-[13px] text-muted lg:block">Захиалгын код</span>
          <span className="tnum text-[28px] font-medium tracking-[0.02em] lg:text-[32px]">
            {order.code}
          </span>
          <div className="lg:mt-1">
            <CopyButton value={order.code} small />
          </div>
          <span className="hidden text-[14px] text-ink-2 lg:block">
            Бараа авахдаа энэ кодыг үзүүлнэ.
          </span>
          {trackUrl && (
            <span className="hidden break-all text-[13px] text-ink-2 lg:block">{trackUrl}</span>
          )}
        </div>

        <p className="order-3 m-0 max-w-[300px] text-center text-[17px] leading-[1.6] lg:hidden">
          {leasingPlaced || cancelled ? (
            subtitle
          ) : etaFrom && eta ? (
            <>
              Төлбөр бүрэн төлөгдсөн. Барааг{" "}
              <span className="tnum">{rangeLabel(etaFrom, eta)}</span>-нд ирнэ.
            </>
          ) : (
            "Төлбөр бүрэн төлөгдсөн. Бараа ирэхэд мэдэгдэнэ."
          )}
        </p>
      </div>

      <div className="mt-6 h-px bg-line lg:hidden" />

      {/* Захиалгын хураангуй */}
      <div className="px-4 pt-6 lg:rounded-[12px] lg:border lg:border-line lg:px-5 lg:py-5 lg:pt-5">
        <div className="mb-3 text-[15px] font-medium">Захиалгын хураангуй</div>
        <OrderSummary order={order} />
        {leasingPlaced && order.payPlan && (
          <div className="mt-4">
            <LeasingPaySchedule plan={order.payPlan} />
          </div>
        )}
      </div>
        </div>

        {/* Баруун багана — хянах руу очих */}
        <div className="lg:flex lg:flex-col lg:gap-4">
      <div className="mt-6 h-px bg-line lg:hidden" />

      <div className="flex flex-col items-center gap-3 px-4 pb-8 pt-6 lg:px-0 lg:pb-0 lg:pt-0">
        <Link href={`/t/${order.code}`} className="w-full no-underline">
          <Button full size="bar" variant="outline">
            Захиалгаа хянах
          </Button>
        </Link>
        {trackUrl && (
          <span className="break-all text-center text-[13px] text-ink-2 lg:hidden">{trackUrl}</span>
        )}
        {store && !cancelled && (
          <p className="m-0 text-center text-[13px] text-ink-2 lg:text-left">
            Бараа ирэхэд{" "}
            <span className="tnum">{phoneLabel(order.customer.phone)}</span> дугаар руу SMS
            илгээнэ.
          </p>
        )}
        {order.contact && (
          <div className="w-full">
            <OrderContactCard order={order} shopHours={store?.workHours} />
          </div>
        )}
        {extraOrders.map((extra) =>
          extra.contact && extra.contact.kind !== order.contact?.kind ? (
            <div key={extra.code} className="w-full">
              <OrderContactCard order={extra} shopHours={store?.workHours} />
            </div>
          ) : null,
        )}
      </div>
        </div>
      </div>
    </div>
  );
}

/** Дизайны хуулах товч — том 36px, жижиг 32px. */
function CopyButton({ value, small }: { value: string; small?: boolean }) {
  const [done, setDone] = useState(false);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return; // Clipboard хаалттай — код нүдэн дээрээ харагдсаар байна.
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };

  return (
    <button
      type="button"
      onClick={copy}
      className={`shrink-0 cursor-pointer rounded-[8px] border border-line bg-bg text-[13px] leading-tight text-ink
        ${small ? "h-8 px-2.5" : "h-9 px-3"}`}
    >
      {done ? "Хуулсан" : "Хуулах"}
    </button>
  );
}
