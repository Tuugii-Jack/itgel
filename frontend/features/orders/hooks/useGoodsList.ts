import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { CustomerGoodsPage, MyOrder } from "@/types";
import type { GoodsTab } from "../lib/goods";

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : "Захиалга ачаалж чадсангүй.");

/** Нэг нүдний бараа, хуудас хуудсаар. Нүд солиход өмнөх нь шинийг иртэл бүдгэрч үлдэнэ. */
export function useGoodsList(tab: GoodsTab) {
  const [list, setList] = useState<(CustomerGoodsPage & { tab: GoodsTab }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    setError(null);
    try {
      const page = await api.myGoods({ state: tab, page: 1 });
      if (current === request.current) setList({ ...page, tab });
    } catch (e) {
      if (current === request.current) setError(messageOf(e));
    }
  }, [tab]);
  useEffect(() => {
    const requests = request, reload = () => void load(), back = () => { if (document.visibilityState === "visible") reload(); };
    const cancel = deferEffect(reload);
    document.addEventListener("visibilitychange", back);
    return () => { cancel(); document.removeEventListener("visibilitychange", back); requests.current++; };
  }, [load]);

  const fresh = list?.tab === tab;
  const more = async () => {
    if (!list || !fresh) return;
    const current = ++request.current;
    setError(null);
    try {
      const next = await api.myGoods({ state: tab, page: list.meta.page + 1 });
      // Энэ хооронд шинэ бараа нэмэгдэж мөрүүд доошилсон бол давхар гарахгүй.
      if (current === request.current) setList({ ...next, tab, data: [...list.data, ...next.data.filter((row) => !list.data.some((old) => old.id === row.id))] });
    } catch (e) {
      if (current === request.current) setError(messageOf(e));
    }
  };
  return { list, fresh, error, load, more: list && fresh && list.meta.page < list.meta.pages ? more : null };
}

const live = (order: MyOrder) => order.status !== "HANDED_OVER" && order.status !== "CANCELLED";
/** Авах аргаа сонгох алхамд хэрэгтэй захиалгууд. Дуусаагүй нь бүгд иртэл уншина: хуудаслалтын ард бараа нуугдахгүй. */
export async function loadOpenOrders(): Promise<MyOrder[]> {
  const orders: MyOrder[] = [];
  for (let page = 1; ; page += 1) {
    const { data, meta } = await api.myOrders(page);
    orders.push(...data.filter((order) => !orders.some((old) => old.code === order.code)));
    if (page >= meta.pages || orders.filter(live).length >= meta.activeCount) return orders.filter(live);
  }
}
