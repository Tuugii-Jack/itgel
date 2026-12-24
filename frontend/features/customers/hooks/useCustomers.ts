import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminCustomer } from "@/types";

type List = { key: string; rows: AdminCustomer[]; page: number; pages: number; total: number };
const PAGE_SIZE = 100;
const SEARCH_WAIT_MS = 350;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

/** Хэрэглэгчдийн жагсаалт. Нэг хүний хуудас нээлттэй бол (`visible` = false) татахгүй, буцахад байсан жагсаалт хэвээр. */
export function useCustomers(visible: boolean) {
  const [q] = useWorkspaceQuery("q", "", true);
  const [phone] = useWorkspaceQuery("phone");
  const unverified = phone === "unverified";
  const key = JSON.stringify({ q: q.trim() || undefined, phone: unverified ? "unverified" : undefined });
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const last = useRef<string | null>(null);
  const loaded = useRef<string | null>(null);

  const fetchPage = useCallback((page: number) => adminApi.customers({ ...(JSON.parse(key) as { q?: string; phone?: string }), page, pageSize: PAGE_SIZE }), [key]);
  const load = useCallback(async () => {
    const request = ++generation.current;
    setMoreLoading(false);
    setError(null);
    setLoading(true);
    try {
      const { data, meta } = await fetchPage(1);
      if (request !== generation.current) return;
      loaded.current = key;
      setList({ key, rows: data, page: 1, pages: meta?.pages ?? 1, total: meta?.total ?? data.length });
    } catch (e) {
      if (request === generation.current) setError(message(e));
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [fetchPage, key]);

  // Бичих бүрд хүсэлт явуулахгүй. Шүүлт солиход хүлээхгүй.
  useEffect(() => {
    if (!visible) return;
    const before = last.current;
    last.current = key;
    if (loaded.current === key) return;
    const requests = generation;
    const typing = before !== null && (JSON.parse(before) as { q?: string }).q !== (JSON.parse(key) as { q?: string }).q;
    if (!typing) {
      const cancel = deferEffect(() => { void load(); });
      return () => { cancel(); requests.current++; };
    }
    const timer = setTimeout(load, SEARCH_WAIT_MS);
    return () => { clearTimeout(timer); requests.current++; };
  }, [key, load, visible]);

  const loadMore = async () => {
    if (!list) return;
    const request = generation.current;
    setMoreLoading(true);
    setError(null);
    try {
      const { data, meta } = await fetchPage(list.page + 1);
      if (request !== generation.current) return;
      const seen = new Set(list.rows.map((row) => row.id));
      setList({ key, rows: [...list.rows, ...data.filter((row) => !seen.has(row.id))], page: list.page + 1, pages: meta?.pages ?? list.pages, total: meta?.total ?? list.total });
    } catch (e) {
      if (request === generation.current) setError(message(e));
    } finally {
      if (request === generation.current) setMoreLoading(false);
    }
  };

  /** Өөр хуудсан дээр өөрчлөгдсөн: жагсаалт дахин харагдахад л шинээр татна. */
  const markChanged = useCallback(() => { loaded.current = null; }, []);

  return { q, unverified, list, loading, fresh: list?.key === key && !loading, moreLoading, error, load, loadMore, markChanged };
}
