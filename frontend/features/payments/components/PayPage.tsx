"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackBar } from "@/components/layout/BackBar";
import { buttonClass, ErrorNote, LinkPending, Skeleton } from "@/components/ui";
import { PhoneAuthForm } from "@/features/auth/components/PhoneAuthForm";
import { api, ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { consumeCheckoutPending } from "@/lib/checkoutDraft";
import { clearCheckoutIdempotencyKey } from "@/lib/checkoutIdempotency";
import { deferEffect } from "@/lib/deferEffect";
import { leasingFeeHold } from "@/lib/leasing";
import { shouldPollSuccess } from "@/lib/orderPolling";
import type { PollStopReason } from "@/lib/poller";
import { useSession } from "@/lib/session";
import { usePolling } from "@/lib/usePolling";
import type { PublicOrder, Store } from "@/types";
import { PaidOrder } from "./PaidOrder";
import { PaymentPanel } from "./PaymentPanel";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 lg:px-6";

/** `/success/[code]` — төлөөгүй бол QPay, төлөгдмөгц «Төлбөр орлоо». */
export function PayPage({ code }: { code: string }) {
  const also = useSearchParams().get("also") ?? "";
  const alsoCodes = useMemo(() => also.split(",").map((value) => value.trim()).filter(Boolean), [also]);
  const session = useSession();
  const cart = useCart();
  const [orders, setOrders] = useState<PublicOrder[]>([]);
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<PollStopReason | null>(null);
  const [restart, setRestart] = useState(0);
  const loaded = useRef(false);
  const me = session.me;

  const load = useCallback(async () => {
    if (!me) return;
    try {
      const [first, extras] = await Promise.all([api.order(code), Promise.all(alsoCodes.map((row) => api.order(row).catch(() => null)))]);
      loaded.current = true;
      setOrders([first, ...extras.filter((row): row is PublicOrder => row != null)]);
      setError(null);
    } catch (e) {
      if (!loaded.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
      throw e;
    }
  }, [code, alsoCodes, me]);
  const reload = useCallback(() => load().catch(() => undefined), [load]);

  useEffect(() => {
    api.store().then(setStore, () => undefined);
  }, []);
  useEffect(() => deferEffect(() => void reload()), [reload]);

  const [order, ...extras] = orders;
  const waiting = orders.filter((row) => shouldPollSuccess(row));
  const pending = waiting.length > 0;
  // Төлбөр бүртгэгдмэгц хуудас өөрөө «Төлбөр орлоо» болно.
  usePolling(load, 10_000, shouldPollSuccess(order ?? null, extras), { restartKey: restart, onStopped: setStopped });

  useEffect(() => {
    if (!me || !order || pending) return;
    if (consumeCheckoutPending(me.id, order.code)) {
      cart.clear();
      clearCheckoutIdempotencyKey();
    }
  }, [me, order, pending, cart]);

  if (!session.loading && !me) {
    return (
      <div className="mx-auto w-full max-w-[460px] px-4 py-8 lg:py-14">
        <h1 className="m-0 mb-5 text-[30px] leading-[1.12] font-extrabold tracking-[-0.035em] text-secondary">Төлбөр</h1>
        <PhoneAuthForm />
      </div>
    );
  }
  if (error) {
    return (
      <div className={`${WRAP} py-6`}>
        <ErrorNote onRetry={reload}>{error}</ErrorNote>
        <Link href="/profile" className={`${buttonClass({ variant: "outline", size: "bar" })} mt-4`}>Миний захиалга<LinkPending /></Link>
      </div>
    );
  }
  if (!order || (pending && !store)) return <PaySkeleton />;
  if (!pending) return <PaidOrder orders={orders} store={store} />;

  const several = orders.length > 1;
  return (
    <>
      <BackBar title="Төлбөр" href="/cart" />
      <div className={`${WRAP} flex flex-col gap-10 pt-2 pb-12 lg:pt-11 lg:pb-20`}>
        {several && <p className="m-0 text-[16px] leading-[1.5] text-ink-2">Барааны эзэн өөр тул {orders.length} тусдаа захиалга болсон. Тус бүрд нь төлнө үү.</p>}
        {waiting.map((row) => (
          <PaymentPanel
            key={row.code}
            order={row}
            store={store!}
            detailed
            onClaimed={reload}
            stopped={stopped === "max_duration"}
            onCheck={() => {
              setStopped(null);
              setRestart((n) => n + 1);
            }}
          />
        ))}
        {!leasingFeeHold(order) && <Link href={`/t/${order.code}`} className={`${buttonClass({ variant: "outline", size: "bar" })} self-stretch lg:self-start`}>Захиалгаа харах<LinkPending /></Link>}
      </div>
    </>
  );
}

export function PaySkeleton() {
  return (
    <div role="status" aria-label="Ачаалж байна">
      <BackBar title="Төлбөр" href="/cart" />
      <div className={`${WRAP} flex flex-col gap-6 pt-2 pb-12 lg:grid lg:grid-cols-[1fr_1.1fr] lg:gap-14 lg:pt-11`}>
        <div className="flex flex-col items-center gap-2 lg:order-2 lg:items-start lg:pt-4">
          <Skeleton className="h-6 w-28" />
          <Skeleton className="h-12 w-52 lg:h-16 lg:w-72" />
          <Skeleton className="h-6 w-48" />
        </div>
        <Skeleton className="h-[364px] w-full rounded-[20px] lg:h-[470px]" />
      </div>
    </div>
  );
}
