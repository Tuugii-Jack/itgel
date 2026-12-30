import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";

type Page<T> = { data: T[]; meta?: { pages?: number; total?: number } };
export type PagedList<T> = { key: string; rows: T[]; page: number; pages: number; total: number };

const SEARCH_WAIT_MS = 350;
const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Ачаалж чадсангүй.");
const typed = (key: string) => (JSON.parse(key) as { q?: string }).q;

/**
 * «Цааш үзэх» товчтой жагсаалт. `key` — шүүлтийн JSON, хайлт нь `q`. Дэлгэц дээрх мөр одоогийн шүүлтийнх мөн эсэхийг
 * `fresh` хэлнэ. `visible` = false (нэг захиалга, нэг хүн нээлттэй) бол татахгүй, буцахад байсан жагсаалт хэвээр.
 * `fetchPage` тогтмол функц байна.
 */
export function usePagedList<T extends { id: string }>(key: string, fetchPage: (key: string, page: number) => Promise<Page<T>>, visible: boolean) {
  const [list, setList] = useState<PagedList<T> | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);
  const last = useRef<string | null>(null);
  /** Энэ шүүлтийн мөр аль хэдийн байна. */
  const loaded = useRef<string | null>(null);

  const load = useCallback(async () => {
    // Үйлдэл явж байхад шүүлт солигдсон: хуучин шүүлтийн мөр шинийг дарж болохгүй.
    if (last.current !== null && last.current !== key) return;
    const request = ++generation.current;
    setMoreLoading(false);
    setError(null);
    setLoading(true);
    try {
      const { data, meta } = await fetchPage(key, 1);
      if (request !== generation.current) return;
      loaded.current = key;
      setList({ key, rows: data, page: 1, pages: meta?.pages ?? 1, total: meta?.total ?? data.length });
    } catch (e) {
      if (request === generation.current) setError(messageOf(e));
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
    // Хаясан хүсэлт «ачаалж байна»-г арилгана: шүүлтээ солиод буцаахад жагсаалт түгжээтэй үлдэхгүй.
    const drop = () => { requests.current++; setLoading(false); };
    if (before === null || typed(before) === typed(key)) {
      const cancel = deferEffect(() => { void load(); });
      return () => { cancel(); drop(); };
    }
    const timer = setTimeout(load, SEARCH_WAIT_MS);
    return () => { clearTimeout(timer); drop(); };
  }, [key, load, visible]);

  const loadMore = async () => {
    if (!list) return;
    const request = generation.current;
    setMoreLoading(true);
    setError(null);
    try {
      const { data, meta } = await fetchPage(key, list.page + 1);
      if (request !== generation.current) return;
      const seen = new Set(list.rows.map((row) => row.id));
      setList({ key, rows: [...list.rows, ...data.filter((row) => !seen.has(row.id))], page: list.page + 1, pages: meta?.pages ?? list.pages, total: meta?.total ?? list.total });
    } catch (e) {
      if (request === generation.current) setError(messageOf(e));
    } finally {
      if (request === generation.current) setMoreLoading(false);
    }
  };

  /** Өөр хуудсан дээр өөрчлөгдсөн: жагсаалт дахин харагдахад л шинээр татна. */
  const markChanged = useCallback(() => { loaded.current = null; }, []);

  return { list, loading, fresh: list?.key === key && !loading, moreLoading, error, load, loadMore, markChanged };
}
