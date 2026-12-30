import { useCallback, useEffect, useRef, useState } from "react";
import { leasingApi } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { usePagedList } from "@/lib/usePagedList";
import { rememberCounts } from "@/lib/workspaceCounts";
import type { AdminOrderRow } from "@/types";
import type { Goods } from "../goods";

const PAGE_SIZE = 30;
const fetchOrders = (key: string, page: number) => leasingApi.orders({ ...(JSON.parse(key) as { goods: Goods; q?: string }), page, pageSize: PAGE_SIZE });
type Summary = Awaited<ReturnType<typeof leasingApi.summary>>;

/** Лизингийн захиалгын жагсаалт ба табуудын тоо. Захиалга нээлттэй бол (`visible` = false) юу ч татахгүй. */
export function useLeasingOrders(goods: Goods, q: string, visible: boolean) {
  const page = usePagedList<AdminOrderRow>(JSON.stringify({ goods, q: q.trim() || undefined }), fetchOrders, visible);
  const [summary, setSummary] = useState<Summary | null>(null);
  const loadSummary = useCallback(() => {
    leasingApi.summary().then((value) => {
      setSummary(value);
      rememberCounts({ dueToday: value.payDueToday });
    }).catch(() => undefined);
  }, []);
  const started = useRef(false);
  useEffect(() => {
    if (!visible || started.current) return;
    return deferEffect(() => { started.current = true; loadSummary(); });
  }, [loadSummary, visible]);
  const { load } = page;
  /** Захиалга дээр юм өөрчлөөд буцахад: мөр, тоо хоёулаа. */
  const reload = useCallback(() => { loadSummary(); return load(); }, [load, loadSummary]);
  return { ...page, summary, reload };
}
