"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, writesSoFar } from "@/lib/api";
import { useSession } from "@/lib/session";
import { createTrackedOrderCache, patchMyOrderList } from "@/lib/trackedOrders";
import type { Me, MyOrder, PublicOrder, Store } from "@/types";

type TrackShell = {
  store: Store | null;
  myOrders: MyOrder[];
  trackedOrders: ReturnType<typeof createTrackedOrderCache>;
  syncOrder: (order: PublicOrder) => void;
};

const Ctx = createContext<TrackShell | null>(null);

export function useTrackShell(): TrackShell {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useTrackShell нь TrackShellProvider дотор байх ёстой.");
  return ctx;
}

/** Захиалга хооронд шилжихэд жагсаалт, өмнө үзсэн захиалга хэвээр үлдэнэ. */
export function TrackShellProvider({ children }: { children: ReactNode }) {
  const session = useSession();
  const customer = session.loading ? null : session.me;
  // Өөр хүн нэвтэрвэл өмнөх хүний өгөгдөл, хүсэлт хамт арилна. Дотор нь байгаа бүхэн дахин үүсдэг тул код бичих `/t` үүний гадна.
  return <CustomerTrackShell key={customer?.id ?? ""} customer={customer}>{children}</CustomerTrackShell>;
}

function CustomerTrackShell({ children, customer }: { children: ReactNode; customer: Me | null }) {
  const [store, setStore] = useState<Store | null>(null);
  const [myOrders, setMyOrders] = useState<MyOrder[]>([]);
  const [trackedOrders] = useState(() => createTrackedOrderCache(api.order, writesSoFar));
  const signedIn = Boolean(customer);

  const syncOrder = useCallback((order: PublicOrder) => {
    trackedOrders.remember(order);
    setMyOrders((rows) => patchMyOrderList(rows, order));
  }, [trackedOrders]);

  useEffect(() => {
    if (!signedIn) return;
    let alive = true;
    api.store().then((value) => alive && setStore(value), () => undefined);
    api.myOrders().then((result) => {
      if (!alive) return;
      setMyOrders(result.data.map((row) => {
        const fresh = trackedOrders.peek(row.code);
        return fresh ? patchMyOrderList([row], fresh)[0]! : row;
      }));
    }, () => undefined);
    return () => {
      alive = false;
    };
  }, [signedIn, trackedOrders]);

  const value = useMemo<TrackShell>(() => ({ store, myOrders, trackedOrders, syncOrder }), [store, myOrders, trackedOrders, syncOrder]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
