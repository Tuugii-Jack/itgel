import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { CourierBoard } from "@/types";

export const messageOf = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Хүргэгчид, хариуцах газрууд. Өөрчлөлт бүрийн дараа серверээс дахин уншина: нэг хүний дүүрэг солигдоход нөгөөгийнх ч өөрчлөгдөнө. */
export function useCouriers() {
  const [board, setBoard] = useState<CourierBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);
  const load = useCallback(async () => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.couriers();
      if (request === requests.current) setBoard(data);
    } catch (e) {
      if (request === requests.current) setError(messageOf(e, "Ачаалж чадсангүй."));
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const current = requests;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); current.current++; };
  }, [load]);
  return { board, loading, error, load };
}
