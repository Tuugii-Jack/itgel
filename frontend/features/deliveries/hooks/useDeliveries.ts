import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { placeZone } from "@/lib/locations";
import { parseDays } from "@/lib/month";
import { groupDeliveriesByDistrict, splitDeliveryZones } from "@/lib/printing/printDeliveries";
import { useMonthQuery } from "@/lib/useMonthQuery";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminDelivery, DeliveryHistory, DeliveryStatus } from "@/types";
import { filterDeliveries, type StatusFilter } from "../utils";

const STATUS: readonly string[] = ["OPEN", "PENDING", "ASSIGNED", "DELIVERED"];
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
const without = (all: Readonly<Record<string, string>>, id: string) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== id));
export type DeliveryPatch = { courierName?: string | null; status?: DeliveryStatus };

/**
 * Хүргэлт: явуулах өдрүүд ба түүх нэг жагсаалттай. Шүүлт бүгд URL-д. Дэлгэц дээрх мөр сонгосон өдрийнх мөн эсэхийг `fresh`
 * хэлнэ: өдөр, төлөв солигдсон мөчөөс шинэ мөр иртэл юу ч хийж, хэвлэж болохгүй.
 */
export function useDeliveries() {
  const { year, month, key: monthKey, today } = useMonthQuery();
  const [tab] = useWorkspaceQuery("tab");
  const [daysRaw] = useWorkspaceQuery("days");
  const [statusRaw] = useWorkspaceQuery("status");
  const [zoneRaw] = useWorkspaceQuery("zone");
  const [districtRaw] = useWorkspaceQuery("district");
  const [q] = useWorkspaceQuery("q", "", true);
  const past = tab === "history";
  const status = (STATUS.includes(statusRaw) ? statusRaw : "") as StatusFilter;
  const zone = zoneRaw === "city" || zoneRaw === "aimag" ? zoneRaw : "";
  const districts = useMemo(() => districtRaw.split(",").filter(Boolean), [districtRaw]);

  const [history, setHistory] = useState<DeliveryHistory | null>(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyRequest = useRef(0);
  const historyRunning = useRef(false);
  const loadHistory = useCallback(async () => {
    const request = ++historyRequest.current;
    historyRunning.current = true;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const data = await adminApi.deliveryHistory(year, month);
      if (request === historyRequest.current) setHistory(data);
    } catch (e) {
      if (request === historyRequest.current) setHistoryError(message(e));
    } finally {
      if (request === historyRequest.current) {
        historyRunning.current = false;
        setHistoryLoading(false);
      }
    }
  }, [year, month]);
  useEffect(() => {
    const requests = historyRequest;
    const cancel = deferEffect(() => { void loadHistory(); });
    return () => { cancel(); requests.current++; };
  }, [loadHistory]);
  /** Дэлгэц дээрх сарын тоо. Өөр сарынх үлдсэн бол ашиглахгүй. */
  const monthDays = useMemo(() => new Map((history && history.year === year && history.month === month ? history.days : []).map((day) => [day.date, day])), [history, year, month]);

  const picked = parseDays(daysRaw).join(",");
  // Түүхэнд өдөр заагаагүй бол өнөөдөр хүртэлх хамгийн сүүлийн хүргэлттэй өдөр.
  const daysKey = past ? (picked.split(",")[0] || [...monthDays.keys()].find((day) => day <= today) || [...monthDays.keys()].at(-1) || "") : picked || today;
  const serverStatus = past || status === "OPEN" ? "" : status;
  const key = daysKey && `${daysKey}|${serverStatus}`;

  const [list, setList] = useState<{ key: string; rows: AdminDelivery[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const request = useRef(0);
  const loaded = useRef("");
  const load = useCallback(async () => {
    if (!key) return;
    const [days, wanted] = key.split("|") as [string, string];
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const rows = await adminApi.deliveries({ days, status: wanted || undefined, pageSize: 500 });
      if (current !== request.current) return;
      loaded.current = key;
      setList({ key, rows });
    } catch (e) {
      if (current === request.current) setError(message(e));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [key]);
  useEffect(() => {
    const requests = request;
    if (!key || loaded.current === key) return deferEffect(() => setLoading(false));
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [key, load]);

  const fresh = Boolean(key) && list?.key === key && !loading;
  const rows = useMemo(() => list?.rows ?? [], [list]);
  /** Дүүргээс бусад шүүлт орсон. Дэлгэцийн дараалал: хот, аймаг, дүүрэг, хороо; хүргэсэн нь төгсгөлд. */
  const { base, groups, zones } = useMemo(() => {
    const filtered = past ? rows : filterDeliveries(rows, { status, zone, q }, placeZone);
    const byPlace = splitDeliveryZones(groupDeliveriesByDistrict(filtered));
    return { base: byPlace.flatMap((entry) => entry.groups).flatMap((group) => group.rows), groups: byPlace.flatMap((entry) => entry.groups), zones: byPlace };
  }, [rows, past, status, zone, q]);
  const visible = useMemo(() => {
    const own = districts.length === 0 ? base : base.filter((row) => districts.includes(row.district));
    return [...own.filter((row) => row.status !== "DELIVERED"), ...own.filter((row) => row.status === "DELIVERED")];
  }, [base, districts]);

  /** Бичиж байгаа, хараахан хадгалаагүй нэр. Мөр шүүлтээр нуугдаад буцаж гарахад ч үлдэнэ. */
  const [drafts, setDrafts] = useState<Readonly<Record<string, string>>>({});
  const [failures, setFailures] = useState<Readonly<Record<string, string>>>({});
  const draft = useCallback((id: string, value: string) => setDrafts((all) => ({ ...all, [id]: value })), []);
  const save = useCallback(async (row: AdminDelivery, patch: DeliveryPatch): Promise<boolean> => {
    const { id } = row;
    setFailures((all) => without(all, id));
    try {
      await adminApi.updateDelivery(id, patch);
    } catch (e) {
      setFailures((all) => ({ ...all, [id]: e instanceof ApiError ? e.message : "Хадгалж чадсангүй." }));
      return false;
    }
    setList((current) => current && { ...current, rows: current.rows.map((entry) => (entry.id === id ? { ...entry, ...patch } : entry)) });
    if (patch.courierName !== undefined) setDrafts((all) => without(all, id));
    // Сарын тоо ачаалж байсан бол тэр хариу хадгалахаас өмнөх: дахин асууна.
    if (historyRunning.current) void loadHistory();
    else if (patch.status === "DELIVERED") {
      const date = new Date(Date.parse(row.scheduledDay) + 8 * 3_600_000).toISOString().slice(0, 10);
      const before = row.status === "ASSIGNED" ? "assigned" : "pending";
      const move = <T extends { delivered: number; assigned: number; pending: number }>(entry: T): T => ({ ...entry, delivered: entry.delivered + 1, [before]: Math.max(0, entry[before] - 1) });
      setHistory((current) => current && current.days.some((day) => day.date === date) ? { ...current, summary: move(current.summary), days: current.days.map((day) => (day.date === date ? move(day) : day)) } : current);
    }
    return true;
  }, [loadHistory]);

  const setDays = (days: string[]) => updateWorkspaceQuery({ days: !past && days.join(",") === today ? null : days.join(",") || null, district: null });
  return {
    past, year, month, monthKey, today, days: daysKey ? daysKey.split(",") : [], status, zone, districts, q,
    history, historyLoading, historyError, loadHistory, monthDays,
    list, loading, error, load, fresh, rows, base, groups, zones, visible, drafts, draft, failures, save, setDays,
  };
}
