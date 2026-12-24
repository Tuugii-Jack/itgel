import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";

/**
 * Түлхүүрээрээ уншдаг өгөгдөл: сар, өдөр, хайлт, нэг бараа. Хожуу ирсэн хариу шинэ сонголтыг дарахгүй. `data` нь өмнөх
 * сонголтынх үлдэж болно, одоогийнх мөн эсэхийг `fresh` хэлнэ. `fetcher` тогтмол функц байна.
 */
export function useKeyed<T>(key: string | null, fetcher: (key: string) => Promise<T>, waitMs = 0) {
  const [found, setFound] = useState<{ key: string; data: T } | null>(null);
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const request = useRef(0);
  const load = useCallback(async () => {
    if (!key) return;
    const current = ++request.current;
    setFailed(null);
    setLoading(true);
    try {
      const data = await fetcher(key);
      if (current === request.current) setFound({ key, data });
    } catch (e) {
      if (current === request.current) setFailed({ key, message: e instanceof ApiError ? e.message : "Ачаалж чадсангүй." });
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [key, fetcher]);
  useEffect(() => {
    const requests = request;
    if (waitMs === 0) {
      const cancel = deferEffect(() => { void load(); });
      return () => { cancel(); requests.current++; };
    }
    const timer = setTimeout(load, waitMs);
    return () => { clearTimeout(timer); requests.current++; };
  }, [load, waitMs]);
  return { data: key ? (found?.data ?? null) : null, fresh: key !== null && found?.key === key && !loading, error: key !== null && failed?.key === key ? failed.message : null, reload: load };
}
