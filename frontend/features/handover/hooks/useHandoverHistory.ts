import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useMonthQuery } from "@/lib/useMonthQuery";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { HandoverHistory } from "@/types";

/** Өгсөн түүх сараар. Сар, өдөр нь URL-д. */
export function useHandoverHistory() {
  const { year, month, key, today } = useMonthQuery();
  const [dayRaw] = useWorkspaceQuery("day");
  const [history, setHistory] = useState<HandoverHistory | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);

  const load = useCallback(async () => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.handoverHistory(year, month);
      if (request === requests.current) setHistory(data);
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [year, month]);
  useEffect(() => {
    const current = requests;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); current.current++; };
  }, [load]);

  const day = history?.days.find((entry) => entry.date === dayRaw) ?? history?.days.find((entry) => entry.date === today) ?? history?.days[0] ?? null;
  return { monthKey: key, today, history, loading, error, load, day, setMonth: (next: string) => updateWorkspaceQuery({ month: next === today.slice(0, 7) ? null : next, day: null }), setDay: (next: string) => updateWorkspaceQuery({ day: next }) };
}
