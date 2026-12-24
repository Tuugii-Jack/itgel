"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminProduct } from "@/types";
import { releaseRows, untilNextClose } from "../releases";

/** Сервер нэг удаад 100 бараа өгнө. */
const PAGE_SIZE = 100;
const SEARCH_WAIT_MS = 300;
/** setTimeout 24 хоногоос урт хугацааг шууд дуусгачихдаг. */
const WAIT_MAX_MS = 24 * 3_600_000;
type List = { q: string; products: AdminProduct[]; page: number; pages: number; total: number };
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

/** Жагсаалт хаанаас ирэх. Тогтмол функц байна. */
type Source = (query: { q?: string; page?: number; pageSize: number }, ready: boolean) => ReturnType<typeof adminApi.products>;
const SHOP: Source = (query, ready) => adminApi.products({ type: ready ? "ready" : "order", ...query });

/** Урьдчилсан эсвэл бэлэн гаргалтууд. Таб нь татсан жагсаалтаас хуваагдана: солиход хүсэлт явахгүй. */
export function useReleases(ready: boolean, visible: boolean, source: Source = SHOP) {
  const [search] = useWorkspaceQuery("q", "", true);
  const q = search.trim().slice(0, 100);
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);
  const last = useRef<string | null>(null);
  const loaded = useRef<string | null>(null);

  const fetchPage = useCallback((page: number) => source({ q: q || undefined, page: page > 1 ? page : undefined, pageSize: PAGE_SIZE }, ready), [source, ready, q]);
  const load = useCallback(async () => {
    const request = ++requests.current;
    // Дахин татаж байхад маягт нээгдвэл хариуг хаяна: буцаж ирэхэд хуучин жагсаалтад итгэхгүй.
    if (loaded.current === q) loaded.current = null;
    setLoading(true);
    setError(null);
    try {
      const { data, meta } = await fetchPage(1);
      if (request !== requests.current) return;
      loaded.current = q;
      setList({ q, products: data, page: 1, pages: meta?.pages ?? 1, total: meta?.total ?? data.length });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [fetchPage, q]);

  const loadMore = async () => {
    if (!list) return;
    const request = requests.current;
    setError(null);
    try {
      const { data, meta } = await fetchPage(list.page + 1);
      if (request !== requests.current) return;
      const known = new Set(list.products.map((row) => row.id));
      setList({ ...list, products: [...list.products, ...data.filter((row) => !known.has(row.id))], page: list.page + 1, pages: meta?.pages ?? list.pages, total: meta?.total ?? list.total });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    }
  };

  useEffect(() => {
    if (!visible) return;
    if (loaded.current === q) {
      last.current = q;
      return;
    }
    const current = requests;
    const typing = last.current !== null && last.current !== q;
    last.current = q;
    const timer = setTimeout(load, typing ? SEARCH_WAIT_MS : 0);
    // Хаясан хүсэлт «ачаалж байна»-г арилгахгүй: эс тэгвэл шүүлтээ буцаахад мөрүүд түгжээтэй үлдэнэ.
    return () => { clearTimeout(timer); current.current++; setLoading(false); };
  }, [q, load, visible]);
  const markChanged = useDeferredReload(load, visible);

  const products = list?.products;
  const rows = useMemo(() => releaseRows(products ?? [], ready), [products, ready]);
  // Секунд тутам бүх мөрийг дахин зурахгүй: гаргалт хаагдах мөчид л.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const wait = untilNextClose(rows, Date.now());
    if (wait === null) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(wait + 50, WAIT_MAX_MS));
    return () => clearTimeout(timer);
  }, [rows, now]);

  return { q: search, list, rows, now, fresh: list?.q === q && !loading, complete: list !== null && list.page >= list.pages, error, load, loadMore, markChanged };
}
