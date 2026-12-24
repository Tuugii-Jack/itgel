import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { appendUniqueById } from "../selection";

type Page<T, Totals> = { rows: T[]; nextCursor: string | null; totals: Totals };
const SEARCH_WAIT_MS = 350;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
const searchOf = (key: string) => (JSON.parse(key) as { q?: string }).q;

/** Шүүлтээрээ (`key`, JSON) уншдаг, цааш үздэг жагсаалт. Хожуу хариу шинэ шүүлтийг дарахгүй. `key` = null бол татахгүй. */
export function useCursorList<T extends { id: string }, Totals>(key: string | null, fetchPage: (key: string, cursor?: string) => Promise<Page<T, Totals>>) {
  const [list, setList] = useState<(Page<T, Totals> & { key: string }) | null>(null);
  const [loading, setLoading] = useState(true);
  const [moreLoading, setMoreLoading] = useState(false);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const generation = useRef(0);
  const last = useRef<string | null>(null);

  const load = useCallback(async () => {
    if (!key) return;
    const request = ++generation.current;
    setFailed(null);
    setMoreLoading(false);
    setLoading(true);
    try {
      const page = await fetchPage(key);
      if (request === generation.current) setList({ ...page, key });
    } catch (e) {
      if (request === generation.current) setFailed({ key, message: message(e) });
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [key, fetchPage]);
  useEffect(() => {
    const requests = generation;
    const typing = key !== null && last.current !== null && searchOf(last.current) !== searchOf(key);
    last.current = key;
    if (!typing) {
      const cancel = deferEffect(() => { void load(); });
      return () => { cancel(); requests.current++; };
    }
    const timer = setTimeout(load, SEARCH_WAIT_MS);
    return () => { clearTimeout(timer); requests.current++; };
  }, [key, load]);

  const fresh = key !== null && list?.key === key && !loading;
  const loadMore = async () => {
    if (!key || !fresh || !list?.nextCursor) return;
    const request = generation.current;
    setMoreLoading(true);
    setFailed(null);
    try {
      const page = await fetchPage(key, list.nextCursor);
      if (request === generation.current) setList({ ...page, key, rows: appendUniqueById(list.rows, page.rows) });
    } catch (e) {
      if (request === generation.current) setFailed({ key, message: message(e) });
    } finally {
      if (request === generation.current) setMoreLoading(false);
    }
  };
  return { list: key ? list : null, fresh, moreLoading, error: key !== null && failed?.key === key ? failed.message : null, reload: load, loadMore };
}
