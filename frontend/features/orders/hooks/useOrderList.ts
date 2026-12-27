"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { rememberCounts } from "@/lib/workspaceCounts";
import type { AdminBatch, AdminOrderRow, AdminSummary } from "@/types";
import type { OrderStage } from "../lib/stage";

export type OrderFilters = { stage: OrderStage; status: string; batch: string; claimed: boolean; deleted: boolean; q: string };
type List = { key: string; rows: AdminOrderRow[]; page: number; pages: number; total: number };

const PAGE_SIZE = 30;
const SEARCH_WAIT_MS = 350;
export const orderQuery = ({ stage, status, batch, claimed, deleted, q }: OrderFilters) => ({
  stage: stage === "all" ? undefined : stage,
  status: status || undefined, batch: batch || undefined, q: q || undefined, deleted: deleted || undefined, claimed: claimed || undefined,
});

/**
 * Захиалгын жагсаалт. Дэлгэц дээрх мөр одоогийн шүүлтийнх мөн эсэхийг `fresh` хэлнэ: шүүлт солигдсон мөчөөс шинэ мөр
 * иртэл сонголт хоосон, бөөнөөр юу ч хийх боломжгүй.
 */
export function useOrderList(filters: OrderFilters, { withSummary, visible }: { withSummary: boolean; /** Дэлгэрэнгүй нээлттэй бол жагсаалт татахгүй. */ visible: boolean }) {
  const key = JSON.stringify(orderQuery(filters));
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<AdminSummary | null>(null);
  const [batches, setBatches] = useState<AdminBatch[]>([]);
  const [picked, setPicked] = useState<{ key: string; ids: ReadonlySet<string> }>({ key: "", ids: new Set() });
  const generation = useRef(0);
  const last = useRef<string | null>(null);
  /** Энэ шүүлтийн мөр аль хэдийн байна: дэлгэрэнгүйгээс буцахад дахин татахгүй. */
  const loaded = useRef<string | null>(null);

  const fetchPage = useCallback((page: number) => adminApi.orders({ ...(JSON.parse(key) as ReturnType<typeof orderQuery>), page, pageSize: PAGE_SIZE }), [key]);

  const loadSummary = useCallback(() => {
    if (!withSummary) return;
    adminApi.summary().then((value) => {
      setSummary(value);
      rememberCounts({ newOrders: value.newOrders, deliveries: value.pendingDeliveries });
    }).catch(() => undefined);
  }, [withSummary]);

  const load = useCallback(async () => {
    // Үйлдэл явж байхад шүүлт солигдсон: хуучин шүүлтийн мөр шинийг дарж болохгүй.
    if (last.current !== null && last.current !== key) return;
    const request = ++generation.current;
    setMoreLoading(false);
    setError(null);
    setLoading(true);
    try {
      const { data, meta } = await fetchPage(1);
      if (request !== generation.current) return;
      loaded.current = key;
      setList({ key, rows: data, page: meta?.page ?? 1, pages: meta?.pages ?? 1, total: meta?.total ?? data.length });
    } catch (e) {
      if (request === generation.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [fetchPage, key]);

  /** Өөрчлөлт хийсний дараа: тоо, жагсаалт хоёулаа. */
  const reload = useCallback(() => {
    loadSummary();
    return load();
  }, [load, loadSummary]);

  // Хайж бичих бүрд хүсэлт явуулахгүй. Таб, багц солиход хүлээхгүй.
  useEffect(() => {
    if (!visible) return;
    if (loaded.current === key) {
      last.current = key;
      return;
    }
    // Хаясан хүсэлт «ачаалж байна»-г арилгахгүй: буцаж ирэхэд жагсаалт түгжээтэй үлдэнэ.
    const requests = generation;
    const typing = last.current !== null && (JSON.parse(last.current) as { q?: string }).q !== (JSON.parse(key) as { q?: string }).q;
    last.current = key;
    if (!typing) {
      const cancel = deferEffect(() => { void load(); });
      return () => { cancel(); requests.current++; setLoading(false); };
    }
    const timer = setTimeout(load, SEARCH_WAIT_MS);
    return () => { clearTimeout(timer); requests.current++; setLoading(false); };
  }, [key, load, visible]);

  const extras = useRef(false);
  useEffect(() => {
    if (!visible || extras.current) return;
    return deferEffect(() => {
      extras.current = true;
      loadSummary();
      adminApi.batches({ pageSize: 100 }).then((value) => setBatches(value.data), () => undefined);
    });
  }, [loadSummary, visible]);

  const loadMore = async () => {
    if (!list) return;
    const request = generation.current;
    setMoreLoading(true);
    setError(null);
    try {
      const { data, meta } = await fetchPage(list.page + 1);
      if (request !== generation.current) return;
      const seen = new Set(list.rows.map((row) => row.id));
      setList({ key, rows: [...list.rows, ...data.filter((row) => !seen.has(row.id))], page: meta?.page ?? list.page + 1, pages: meta?.pages ?? list.pages, total: meta?.total ?? list.total });
    } catch (e) {
      if (request === generation.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === generation.current) setMoreLoading(false);
    }
  };

  const fresh = list?.key === key && !loading;
  const selected = fresh && picked.key === key ? picked.ids : NONE;
  const pick = useCallback((change: (ids: ReadonlySet<string>) => ReadonlySet<string>) => {
    setPicked((current) => ({ key, ids: change(current.key === key ? current.ids : NONE) }));
  }, [key]);
  const toggle = useCallback((id: string) => pick((ids) => {
    const next = new Set(ids);
    if (!next.delete(id)) next.add(id);
    return next;
  }), [pick]);

  return { list, loading, fresh, moreLoading, error, summary, batches, selected, pick, toggle, load, reload, loadMore };
}

const NONE: ReadonlySet<string> = new Set();
