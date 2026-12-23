"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { trimTrailingSlash } from "@/lib/pathname";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { PhoneAuthForm } from "@/features/auth/components/PhoneAuthForm";
import { Badge, Card, Skeleton, Spinner, type Tone } from "@/components/ui";
import { api } from "@/lib/api";
import { dayLabel, money } from "@/lib/format";
import { leasingFeeHold } from "@/lib/leasing";
import { useSession } from "@/lib/session";
import { createTrackedOrderCache, patchMyOrderList } from "@/lib/trackedOrders";
import type { Me, MyOrder, OrderStatus, PublicOrder, Store } from "@/types";

export const STATUS_TONE: Record<OrderStatus, Tone> = {
  NEW: "neutral",
  CONFIRMED: "info",
  IN_BATCH: "info",
  IN_TRANSIT: "info",
  ARRIVED: "ok",
  HANDED_OVER: "ok",
  CANCELLED: "danger",
};

type TrackShell = {
  store: Store | null;
  myOrders: MyOrder[];
  trackedOrders: ReturnType<typeof createTrackedOrderCache>;
  syncOrder: (order: PublicOrder) => void;
  chromeHidden: boolean;
  setChromeHidden: (hidden: boolean) => void;
};

const Ctx = createContext<TrackShell | null>(null);

export function useTrackShell(): TrackShell {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTrackShell нь TrackShellProvider дотор байх ёстой.");
  return ctx;
}

export function TrackShellProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const customer = session.loading ? null : session.me;
  // Reset cached data, pending requests and rendered details together on account changes.
  return (
    <CustomerTrackShell key={customer?.id ?? ""} customer={customer}>
      {children}
    </CustomerTrackShell>
  );
}

function CustomerTrackShell({
  children,
  customer,
}: {
  children: ReactNode;
  customer: Me | null;
}) {
  const [store, setStore] = useState<Store | null>(null);
  const [myOrders, setMyOrders] = useState<MyOrder[]>([]);
  const [trackedOrders] = useState(() => createTrackedOrderCache(api.order));
  const [chromeHidden, setChromeHidden] = useState(false);

  const syncOrder = useCallback((order: PublicOrder) => {
    trackedOrders.remember(order);
    setMyOrders((rows) => patchMyOrderList(rows, order));
  }, [trackedOrders]);

  useEffect(() => {
    let alive = true;
    api
      .store()
      .then((value) => alive && setStore(value))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!customer) return;
    let alive = true;
    api
      .myOrders()
      .then((result) => {
        if (!alive) return;
        setMyOrders(
          result.data.map((row) => {
            const fresh = trackedOrders.peek(row.code);
            return fresh ? patchMyOrderList([row], fresh)[0] : row;
          }),
        );
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [customer, trackedOrders]);

  const value = useMemo<TrackShell>(
    () => ({ store, myOrders, trackedOrders, syncOrder, chromeHidden, setChromeHidden }),
    [store, myOrders, trackedOrders, syncOrder, chromeHidden],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

/**
 * Чип/жагсаалт layout дээр үлдэнэ — код солиход бүтэн хуудас арилгахгүй.
 * Хоёр баганат laptop layout-ийг зөвхөн 2+ захиалгатай үед асаана.
 */
export function TrackChrome({ children }: { children: ReactNode }) {
  const pathname = trimTrailingSlash(usePathname());
  const code = pathname.match(/^\/t\/([^/]+)$/)?.[1]?.toUpperCase();
  const { myOrders, chromeHidden } = useTrackShell();
  const session = useSession();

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
          <div className="mb-4 text-[20px] font-medium lg:text-[24px]">Захиалга хянах</div>
          <Card className="flex flex-col gap-3 p-4 lg:p-6">
            <PhoneAuthForm />
          </Card>
        </div>
      </div>
    );
  }

  if (!code) return children;

  const multi = myOrders.length >= 2;

  return (
    <div className="screen max-w-full overflow-x-hidden pb-8">
      <div className={chromeHidden ? "hidden" : "hidden px-10 pt-8 lg:block"}>
        <div className="text-[24px] font-medium">Захиалга хянах</div>
      </div>

      <div
        className={`min-w-0 lg:items-start lg:px-10 lg:pt-6 ${
          multi && !chromeHidden ? "lg:grid lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-8" : ""
        }`}
      >
        {multi ? (
          <div className={chromeHidden ? "hidden" : "contents"}>
            <OrderList orders={myOrders} current={code} />
          </div>
        ) : null}
        <div className="min-w-0 max-w-full overflow-x-hidden lg:flex lg:flex-col lg:gap-6">
          {multi ? (
            <div className={chromeHidden ? "hidden" : "contents"}>
              <OrderChips orders={myOrders} current={code} />
            </div>
          ) : null}
          {children}
        </div>
      </div>
    </div>
  );
}

export function TrackDetailSkeleton() {
  return (
    <div className="px-4 pt-5 lg:px-0 lg:pt-0">
      <Skeleton className="h-8 w-40" />
      <Skeleton className="mt-2 h-4 w-28" />
      <div className="mt-6 grid grid-cols-3 gap-2">
        <Skeleton className="h-1 w-full rounded-full" />
        <Skeleton className="h-1 w-full rounded-full" />
        <Skeleton className="h-1 w-full rounded-full" />
      </div>
      <Skeleton className="mt-5 h-28 w-full rounded-[12px]" />
      <Skeleton className="mt-6 h-40 w-full rounded-[12px]" />
    </div>
  );
}

function OrderList({ orders, current }: { orders: MyOrder[]; current: string }) {
  const { trackedOrders } = useTrackShell();
  return (
    <div className="hidden lg:sticky lg:top-6 lg:flex lg:flex-col lg:gap-2.5">
      {orders.map((order) => {
        const active = order.code === current;
        const feeHold = leasingFeeHold(order);
        return (
          <Link
            key={order.code}
            href={`/t/${order.code}`}
            scroll={false}
            prefetch
            onMouseEnter={() => trackedOrders.prefetch(order.code)}
            onFocus={() => trackedOrders.prefetch(order.code)}
            onTouchStart={() => trackedOrders.prefetch(order.code)}
            className={`flex flex-col gap-2 rounded-[12px] border p-4 no-underline ${
              active ? "border-ink bg-surface" : "border-line bg-bg hover:bg-surface"
            }`}
          >
            <span className="flex w-full items-start justify-between gap-3">
              <span className="tnum text-[15px]">{order.code}</span>
              <Badge tone={feeHold ? "warn" : STATUS_TONE[order.status]}>
                {order.statusLabel}
              </Badge>
            </span>
            <span className="flex w-full items-center justify-between gap-3 text-[13px] text-muted">
              <span className="tnum">{dayLabel(order.createdAt)}</span>
              <span className="tnum">
                {money(order.dueAmount > 0 ? order.dueAmount : order.subtotal)}
              </span>
            </span>
          </Link>
        );
      })}
    </div>
  );
}

function OrderChips({ orders, current }: { orders: MyOrder[]; current: string }) {
  const { trackedOrders } = useTrackShell();
  return (
    <div className="w-full min-w-0 max-w-full overflow-x-auto px-4 pt-3 lg:hidden">
      <div className="no-scrollbar flex w-max max-w-none gap-2">
        {orders.map((order) => {
          const active = order.code === current;
          return (
            <Link
              key={order.code}
              href={`/t/${order.code}`}
              scroll={false}
              prefetch
              onMouseEnter={() => trackedOrders.prefetch(order.code)}
              onFocus={() => trackedOrders.prefetch(order.code)}
              onTouchStart={() => trackedOrders.prefetch(order.code)}
              className={`tnum flex h-9 shrink-0 items-center rounded-[8px] border px-3 text-[13px] whitespace-nowrap no-underline ${
                active ? "border-ink bg-ink text-white" : "border-line bg-bg text-ink"
              }`}
            >
              {order.code}
            </Link>
          );
        })}
      </div>
    </div>
  );
}
