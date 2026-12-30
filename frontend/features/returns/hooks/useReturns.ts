import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { parseDays } from "@/lib/month";
import { useMonthQuery } from "@/lib/useMonthQuery";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { ReturnsCalendar, ReturnsList } from "@/types";
import { currentPayoutDay } from "../utils";

const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
const NONE: ReadonlySet<string> = new Set();

/**
 * Буцаалтын өдөр, хүмүүс. Чагт нь яг харагдаж байгаа өдөртэй хамт хадгалагдана: өдөр солигдмогц хоосорч, шинэ жагсаалт
 * иртэл юу ч чагталж болохгүй.
 */
export function useReturns() {
  const { year, month, key: monthKey, today } = useMonthQuery();
  const [daysRaw] = useWorkspaceQuery("days");
  const [calendar, setCalendar] = useState<(ReturnsCalendar & { key: string }) | null>(null);
  const [list, setList] = useState<{ key: string; data: ReturnsList } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [picked, setPicked] = useState<{ key: string; ids: ReadonlySet<string> }>({ key: "", ids: NONE });
  /** Нээж үзсэн өдөр бүрд шилжүүлээгүй хэдэн хүн үлдсэн. Календарь үүнийг хэлдэггүй. */
  const [left, setLeft] = useState<Readonly<Record<string, number>>>({});
  const calendarRequest = useRef(0);
  const listRequest = useRef(0);

  const loadCalendar = useCallback(async () => {
    const request = ++calendarRequest.current;
    setError(null);
    try {
      const data = await adminApi.returnsCalendar(year, month);
      if (request === calendarRequest.current) setCalendar({ ...data, key: monthKey });
    } catch (e) {
      if (request === calendarRequest.current) setError(message(e));
    }
  }, [year, month, monthKey]);
  useEffect(() => {
    const requests = calendarRequest;
    const cancel = deferEffect(() => { void loadCalendar(); });
    return () => { cancel(); requests.current++; };
  }, [loadCalendar]);

  const calendarDays = calendar?.key === monthKey ? calendar.days : null;
  const wanted = parseDays(daysRaw).filter((day) => day.startsWith(monthKey)).slice(0, 3);
  const key = wanted.join(",") || (calendarDays ? currentPayoutDay(calendarDays.map((day) => day.date), today) : "");

  const latest = useRef(key);
  useEffect(() => { latest.current = key; }, [key]);
  const keep = useCallback((forKey: string, data: ReturnsList) => {
    // Тэмдэглэж байхад «буцах» дарсан бол өмнөх өдрийн хариу шинэ өдрийн жагсаалтыг дарахгүй.
    if (forKey === latest.current) setList({ key: forKey, data });
    if (!forKey.includes(",")) setLeft((all) => ({ ...all, [forKey]: data.payouts.filter((row) => !row.paid).length }));
  }, []);
  const load = useCallback(async () => {
    if (!key) return;
    const request = ++listRequest.current;
    setLoading(true);
    setError(null);
    try {
      const data = await adminApi.returns(key.split(","));
      if (request === listRequest.current) keep(key, data);
    } catch (e) {
      if (request === listRequest.current) setError(message(e));
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [key, keep]);
  useEffect(() => {
    const requests = listRequest;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [load]);

  const fresh = Boolean(key) && list?.key === key && !loading;
  const checked = fresh && picked.key === key ? picked.ids : NONE;
  const check = (ids: ReadonlySet<string>) => setPicked({ key, ids });
  /** Хариу нь тэр өдрийн шинэ жагсаалт: дахин татахгүй. */
  const confirm = async (ids: string[]) => {
    // Харж байгаа нийт дүнгээ илгээнэ: энэ хооронд нэмсэн буцаалт хараагүй байж «шилжүүлсэн» болохгүй.
    const seen = Object.fromEntries((list?.data.payouts ?? []).filter((row) => ids.includes(row.customerId)).map((row) => [row.customerId, row.paid ? row.amount : row.amount + row.paidAmount]));
    let data: ReturnsList;
    try {
      data = await adminApi.confirmReturnPayouts(key.split(","), ids, seen);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) await adminApi.returns(key.split(",")).then((fresh) => keep(key, fresh), () => undefined);
      throw e;
    }
    keep(key, data);
    setPicked({ key, ids: NONE });
  };
  const setDays = (days: string[]) => updateWorkspaceQuery({ days: [...days].sort().join(",") || null });
  const setMonth = (next: string) => updateWorkspaceQuery({ month: next === today.slice(0, 7) ? null : next, days: null });
  return { monthKey, today, calendarDays, days: key ? key.split(",") : [], listKey: key, list, fresh, loading, error, retry: () => (calendarDays ? load() : loadCalendar().then(load)), left, checked, check, confirm, setDays, setMonth };
}
