import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { parseDays } from "@/lib/month";
import { groupDeliveriesByDistrict } from "@/lib/printing/printDeliveries";
import { useMonthQuery } from "@/lib/useMonthQuery";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminDelivery, DeliveryHistory } from "@/types";

const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

/** Түүх: сарын тоо, сонгосон өдрийн хүргэлтүүд. Дэлгэц дээрх мөр сонгосон өдрийнх мөн эсэхийг `fresh` хэлнэ. */
export function useDeliveryHistory() {
  const { year, month, key: monthKey, today } = useMonthQuery();
  const [daysRaw] = useWorkspaceQuery("days");
  const [district] = useWorkspaceQuery("district");

  const [history, setHistory] = useState<DeliveryHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequest = useRef(0);
  const loadHistory = useCallback(async () => {
    const request = ++historyRequest.current;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await adminApi.deliveryHistory(year, month);
      if (request === historyRequest.current) setHistory(data);
    } catch (e) {
      if (request === historyRequest.current) setHistoryError(message(e));
    } finally {
      if (request === historyRequest.current) setHistoryLoading(false);
    }
  }, [year, month]);
  useEffect(() => {
    const requests = historyRequest;
    const cancel = deferEffect(() => { void loadHistory(); });
    return () => { cancel(); requests.current++; };
  }, [loadHistory]);
  /** Дэлгэц дээрх сарын тоо. Өөр сарынх үлдсэн бол ашиглахгүй. */
  const monthDays = useMemo(() => new Map((history && history.year === year && history.month === month ? history.days : []).map((day) => [day.date, day])), [history, year, month]);

  // Өдөр заагаагүй бол өнөөдөр хүртэлх хамгийн сүүлийн хүргэлттэй өдөр.
  const day = parseDays(daysRaw)[0] ?? [...monthDays.keys()].find((date) => date <= today) ?? [...monthDays.keys()].at(-1) ?? "";
  const [list, setList] = useState<{ day: string; rows: AdminDelivery[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const loaded = useRef("");
  const load = useCallback(async () => {
    if (!day) return;
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const rows = await adminApi.deliveries({ days: day, pageSize: 500 });
      if (current !== request.current) return;
      loaded.current = day;
      setList({ day, rows });
    } catch (e) {
      if (current === request.current) setError(message(e));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [day]);
  useEffect(() => {
    const requests = request;
    if (!day || loaded.current === day) return deferEffect(() => setLoading(false));
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [day, load]);

  const fresh = Boolean(day) && list?.day === day && !loading;
  const groups = useMemo(() => groupDeliveriesByDistrict(list?.rows ?? []), [list]);
  const rows = useMemo(() => groups.flatMap((group) => group.rows), [groups]);
  const visible = useMemo(() => {
    const own = district ? rows.filter((row) => row.district === district) : rows;
    return [...own.filter((row) => row.status !== "DELIVERED"), ...own.filter((row) => row.status === "DELIVERED")];
  }, [rows, district]);
  return { monthKey, today, day, district, history, historyLoading, historyError, loadHistory, monthDays, list, loading, error, load, fresh, groups, rows, visible };
}
