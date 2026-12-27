import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { MyOrder, Store } from "@/types";

type List = { orders: MyOrder[]; page: number; pages: number };
const live = (order: MyOrder) => order.status !== "HANDED_OVER" && order.status !== "CANCELLED";

/** Дуусаагүй захиалга бүгд эхнээсээ ирнэ: хуудаслалтын ард «Авахад бэлэн» бараа нуугдахгүй. */
export function useMyGoods() {
  const [list, setList] = useState<List | null>(null);
  const [store, setStore] = useState<Store | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const read = useCallback(async (from: List | null) => {
    const current = ++request.current;
    setError(null);
    try {
      const next: List = { orders: [...(from?.orders ?? [])], page: from?.page ?? 0, pages: from?.pages ?? 1 };
      let active = 0;
      do {
        const { data, meta } = await api.myOrders((next.page += 1));
        if (current !== request.current) return;
        next.pages = meta.pages;
        active = meta.activeCount;
        next.orders.push(...data.filter((order) => !next.orders.some((old) => old.code === order.code)));
      } while (next.page < next.pages && next.orders.filter(live).length < active);
      setList(next);
    } catch (e) {
      if (current === request.current) setError(e instanceof ApiError ? e.message : "Захиалга ачаалж чадсангүй.");
    }
  }, []);
  const load = useCallback(() => read(null), [read]);
  useEffect(() => {
    const requests = request, cancel = deferEffect(() => {
      void load();
      api.store().then(setStore, () => undefined);
    });
    return () => { cancel(); requests.current++; };
  }, [load]);
  return { list, store, error, load, more: list && list.page < list.pages ? () => read(list) : null };
}
