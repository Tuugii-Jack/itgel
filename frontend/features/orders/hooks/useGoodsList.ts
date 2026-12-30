import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { arrivedTicket, setArrivedCount, useArrivedCount } from "@/lib/arrivedCount";
import { deferEffect } from "@/lib/deferEffect";
import type { CustomerGoodsPage } from "@/types";
import type { GoodsTab } from "../lib/goods";

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : "Захиалга ачаалж чадсангүй.");

/** Нэг нүдний бараа, хуудас хуудсаар. Нүд солиход өмнөх нь шинийг иртэл бүдгэрч үлдэнэ. */
export function useGoodsList(tab: GoodsTab, customerId: string) {
  const [list, setList] = useState<(CustomerGoodsPage & { tab: GoodsTab }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current, ticket = arrivedTicket();
    setError(null);
    try {
      const page = await api.myGoods({ state: tab, page: 1 });
      if (current !== request.current) return;
      setList({ ...page, tab });
      setArrivedCount(ticket, customerId, page.meta.counts.arrived);
    } catch (e) {
      if (current === request.current) setError(messageOf(e));
    }
  }, [tab, customerId]);
  useEffect(() => {
    const requests = request, reload = () => void load(), back = () => { if (document.visibilityState === "visible") reload(); };
    const cancel = deferEffect(reload);
    document.addEventListener("visibilitychange", back);
    return () => { cancel(); document.removeEventListener("visibilitychange", back); requests.current++; };
  }, [load]);

  // Улаан тоо энэ жагсаалтаас хойш шинэчлэгдсэн бол жагсаалт нь ч хуучирсан: хоёр тоо зөрөхгүй.
  const arrived = useArrivedCount(), counted = list?.meta.counts.arrived;
  useEffect(() => (counted !== undefined && counted !== arrived ? deferEffect(() => void load()) : undefined), [arrived, counted, load]);

  const fresh = list?.tab === tab;
  const more = async () => {
    if (!list || !fresh) return;
    const current = ++request.current, ticket = arrivedTicket();
    setError(null);
    try {
      const next = await api.myGoods({ state: tab, page: list.meta.page + 1 });
      if (current !== request.current) return;
      // Энэ хооронд шинэ бараа нэмэгдэж мөрүүд доошилсон бол давхар гарахгүй.
      setList({ ...next, tab, data: [...list.data, ...next.data.filter((row) => !list.data.some((old) => old.id === row.id))] });
      setArrivedCount(ticket, customerId, next.meta.counts.arrived);
    } catch (e) {
      if (current === request.current) setError(messageOf(e));
    }
  };
  return { list, fresh, error, arrived, load, more: list && fresh && list.meta.page < list.meta.pages ? more : null };
}
