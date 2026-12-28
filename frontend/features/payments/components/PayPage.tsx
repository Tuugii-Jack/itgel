"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BackBar } from "@/components/layout/BackBar";
import { buttonClass, ErrorNote, LinkPending, Skeleton } from "@/components/ui";
import { SignInPage } from "@/features/auth/components/SignIn";
import { api, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { PollStopReason } from "@/lib/poller";
import { isNamed, useSession } from "@/lib/session";
import { usePolling } from "@/lib/usePolling";
import type { PublicOrder, Store } from "@/types";
import { isCollecting, payGroups, payPartOf, shopDueOf } from "../lib/payParts";
import { CollectPaid } from "./CollectPaid";
import { CombinedPay } from "./CombinedPay";
import { PaidOrder } from "./PaidOrder";
import { PaymentPanel } from "./PaymentPanel";
import { BanksSkeleton } from "./QpayPay";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 lg:px-6";

/** `/success/[code]` — төлөөгүй бол QPay, төлөгдмөгц «Төлбөр орлоо, баярлалаа». */
export function PayPage({ code }: { code: string }) {
  const also = useSearchParams().get("also") ?? "";
  const alsoCodes = useMemo(() => also.split(",").map((value) => value.trim()).filter(Boolean), [also]);
  const session = useSession();
  const [orders, setOrders] = useState<PublicOrder[]>([]);
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stopped, setStopped] = useState<PollStopReason | null>(null);
  const [restart, setRestart] = useState(0);
  const loaded = useRef(false);
  const asked = useRef(0);
  const me = session.me;

  const load = useCallback(async () => {
    if (!me) return;
    const request = ++asked.current;
    try {
      const [first, extras] = await Promise.all([api.order(code), Promise.all(alsoCodes.map((row) => api.order(row).catch(() => null)))]);
      // Төлбөр шалгасны дараах уншилт түрүүлсэн: хоёр захиалгын нэгнийх нь хуучин хариу түүнийг дарахгүй.
      if (request !== asked.current) return;
      loaded.current = true;
      setOrders([first, ...extras.filter((row): row is PublicOrder => row != null)]);
      setError(null);
    } catch (e) {
      // Төлөөгүй захиалга хугацаа нь дуусахад устдаг: ажиллахгүй QR-ыг үлдээхгүй.
      if (request !== asked.current) throw e;
      const gone = e instanceof ApiError && e.status === 404;
      if (gone) setOrders([]);
      if (gone) setError("Захиалга олдсонгүй. Төлбөр нь хугацаандаа ороогүй захиалга цуцлагддаг тул хуучин QR-аар бүү төлөөрэй.");
      else if (!loaded.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
      throw e;
    }
  }, [code, alsoCodes, me]);
  const reload = useCallback(() => load().catch(() => undefined), [load]);

  useEffect(() => {
    api.store().then(setStore, () => undefined);
  }, []);
  useEffect(() => deferEffect(() => void reload()), [reload]);

  const [order] = orders;
  const { combined, single } = payGroups(orders);
  const pending = combined.length + single.length > 0;
  // Төлбөр бүртгэгдмэгц хуудас өөрөө «Төлбөр орлоо, баярлалаа» болно.
  // Нэг QR-ын захиалгууд хамт төлөгддөг: олон бол нэгийг нь л асууж, өөрчлөгдвөл бүгдийг нь уншина.
  const poll = async () => {
    const one = single.length === 0 && combined.length > 2 ? combined[0]! : null, now = one && (await api.order(one.code));
    if (!now || !payPartOf(now) || shopDueOf(now) !== shopDueOf(one!)) await load();
  };
  usePolling(poll, 10_000, pending, { restartKey: restart, onStopped: setStopped });

  if (!session.loading && !isNamed(me)) return <SignInPage back="/" />;
  if (error) {
    return (
      <div className={`${WRAP} py-6`}>
        <ErrorNote onRetry={reload}>{error}</ErrorNote>
        <Link href="/t" className={`${buttonClass({ variant: "outline", size: "bar" })} mt-4`}>Миний захиалга<LinkPending /></Link>
      </div>
    );
  }
  if (!order || (pending && !store)) return <PaySkeleton />;
  if (!pending) return orders.every(isCollecting) ? <CollectPaid orders={orders} store={store} /> : <PaidOrder orders={orders} store={store} />;

  // Сагсны захиалга үү, ирсэн барааны карго юу.
  const collecting = [...combined, ...single].every((row) => row.status !== "NEW"), panels = single.length + (combined.length > 0 ? 1 : 0);
  const shared = { store: store!, stopped: stopped === "max_duration", onCheck: () => { setStopped(null); setRestart((n) => n + 1); } };
  const linkTo = (row: PublicOrder) => row.status !== "NEW" && <Link href={orders.length > 1 ? "/t" : `/t/${row.code}`} className={buttonClass({ variant: "outline", size: "bar" })}>{orders.length > 1 ? "Миний захиалга" : "Захиалгаа харах"}<LinkPending /></Link>;
  return (
    <>
      <BackBar title="Төлбөр" href={collecting ? "/t" : "/cart"} />
      <div className={`${WRAP} flex flex-col gap-10 pt-2 pb-12 lg:pt-11 lg:pb-20`}>
        {panels > 1 && <p className="m-0 text-[16px] leading-[1.5] text-ink-2">{panels} тусдаа төлбөр байна: мөнгө нь өөр өөр дансанд орно. Тус бүрийнх нь QR-аар төлнө үү.</p>}
        {panels === 1 && orders.length > combined.length + single.length && <p className="m-0 text-[16px] leading-[1.5] text-ink-2">Бусад нь төлөгдсөн. Энэ нэг төлбөр үлдлээ.</p>}
        {combined.length > 0 && <CombinedPay key="combined" {...shared} orders={combined} onPaid={reload} footer={single.length === 0 && linkTo(combined[0]!)} />}
        {single.map((row, i) => (
          <PaymentPanel
            key={row.code}
            {...shared}
            order={row}
            detailed
            footer={i === single.length - 1 && linkTo(row)}
            onClaimed={reload}
          />
        ))}
      </div>
    </>
  );
}

export function PaySkeleton() {
  return (
    <div role="status" aria-label="Ачаалж байна">
      <BackBar title="Төлбөр" href="/cart" />
      <div className={`${WRAP} pt-2 pb-12 lg:pt-11 lg:pb-20`}>
        <div className="@container">
          <div className="flex flex-col gap-6 @3xl:grid @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] @3xl:gap-x-14">
            <div className="flex flex-col items-center gap-2 @3xl:order-2 @3xl:items-start @3xl:pt-4">
              <Skeleton className="h-6 w-28" />
              <Skeleton className="h-12 w-52 @3xl:h-16 @3xl:w-72" />
              <Skeleton className="h-6 w-48" />
            </div>
            <div className="flex flex-col gap-6">
              <Skeleton className="h-[364px] w-full rounded-[20px] @3xl:h-[470px]" />
              <BanksSkeleton />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
