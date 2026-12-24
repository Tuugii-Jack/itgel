"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminBatch, BatchListSummary, BatchProgress } from "@/types";

const PAGE_SIZE = 20;
const SEARCH_WAIT_MS = 350;
const PROGRESS: readonly string[] = ["in_transit", "partial", "complete", "mismatch"];
type List = { key: string; rows: AdminBatch[]; page: number; pages: number; total: number; summary: BatchListSummary | null };

/** Багцын жагсаалт. Шүүлт, хуудас URL-д. `visible` биш (багц нээлттэй) үед татахгүй. */
export function useBatches(visible: boolean) {
  const [q] = useWorkspaceQuery("q", "", true);
  const [progressRaw] = useWorkspaceQuery("progress");
  const [from] = useWorkspaceQuery("from");
  const [to] = useWorkspaceQuery("to");
  const [pageRaw] = useWorkspaceQuery("page");
  const progress = (PROGRESS.includes(progressRaw) ? progressRaw : "") as BatchProgress | "";
  const page = /^[1-9]\d{0,3}$/.test(pageRaw) ? Number(pageRaw) : 1;
  const key = JSON.stringify([q.trim(), progress, from, to, page]);

  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);
  const last = useRef<string | null>(null);
  const loaded = useRef<string | null>(null);

  const load = useCallback(async () => {
    const request = ++requests.current;
    const [text, wanted, since, until, number] = JSON.parse(key) as [string, string, string, string, number];
    setLoading(true);
    setError(null);
    try {
      const { data, meta } = await adminApi.batches({ q: text || undefined, progress: wanted || undefined, from: since || undefined, to: until || undefined, page: number, pageSize: PAGE_SIZE });
      if (request !== requests.current) return;
      loaded.current = key;
      setList({ key, rows: data, page: number, pages: meta?.pages ?? 1, total: meta?.total ?? data.length, summary: (meta?.summary as BatchListSummary | undefined) ?? null });
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [key]);

  // Хайж бичих бүрд хүсэлт явуулахгүй. Таб, хуудас солиход хүлээхгүй.
  useEffect(() => {
    if (!visible) return;
    if (loaded.current === key) {
      last.current = key;
      return;
    }
    const current = requests;
    const typing = last.current !== null && JSON.parse(last.current)[0] !== JSON.parse(key)[0];
    last.current = key;
    const timer = setTimeout(load, typing ? SEARCH_WAIT_MS : 0);
    // Хаясан хүсэлт «ачаалж байна»-г арилгахгүй: буцаж ирэхэд жагсаалт түгжээтэй үлдэнэ.
    return () => { clearTimeout(timer); current.current++; setLoading(false); };
  }, [key, load, visible]);

  const markChanged = useDeferredReload(load, visible);
  return { list, loading, fresh: list?.key === key && !loading, error, load, markChanged, filters: { q, progress, from, to, page } };
}
