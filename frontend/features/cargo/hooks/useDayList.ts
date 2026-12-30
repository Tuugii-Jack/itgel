"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import type { CargoDay } from "@/types";
import { chunksOf, dayId, goodsOf, isGood } from "../lib/cargo";

export type DayPage = { days: CargoDay[]; more: boolean };
type Loaded<P extends DayPage> = { key: string; scope: string; version: number; page: P };
type Row = { roundId: string; id?: string };
const SEARCH_WAIT_MS = 300;
/** Нэг хүсэлтийн бараа: хаяг нь хэт урт болохгүй. */
const CHUNK = 80;
const NONE: ReadonlyMap<string, number> = new Map();
const idOf = (row: Row) => row.id ?? row.roundId;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

/**
 * Өдрөөр бүлэглэсэн жагсаалт: «Ачаа»-гийн гурван хэсэг, «Бараагаар». Эхлээд өдрийн хаалттай мөрүүд, барааг нь өдрийг нээх, сонгоход л татна. Дахин
 * ачаалахад хуучин нь бүдгэрч үлдэнэ. `fetchDays`, `fetchGoods` — тогтвортой функц (`useCallback`), `key` — тэдний шүүлт: солигдоход сонголт хоосорно.
 */
export function useDayList<R extends Row, P extends DayPage>({ key, q, good, refresh = 0, visible = true, openAll = false, keepPicked = false, fetchDays, fetchGoods: ask }: {
  key: string; q: string;
  /** Холбоосоор ирсэн гаргалт: өдрийг нь нээнэ. */
  good: string;
  /** Өсөхөд дахин ачаална. */
  refresh?: number;
  /** Дэлгэрэнгүйн ард нуугдсан үед татахгүй. */
  visible?: boolean;
  /** Өдөр бүр нээлттэй эхэлнэ. */
  openAll?: boolean;
  /** Сонгосон барааг өдөр нь хаалттай ч татна. */
  keepPicked?: boolean;
  fetchDays: (query: { q?: string; before?: string }) => Promise<P>; fetchGoods: (ids: readonly string[]) => Promise<R[]>;
}) {
  const [data, setData] = useState<Loaded<P> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Сонгосон бараа, ширхэг. Өөр зүйл хайхад ч хэвээр: олон өдрийн барааг нэг нэгээр нь хайж чагтална. */
  const [picked, setPicked] = useState<{ key: string; picks: ReadonlyMap<string, number> }>({ key, picks: NONE });
  const picks = picked.key === key ? picked.picks : NONE;
  const setPicks = useCallback((change: (now: ReadonlyMap<string, number>) => ReadonlyMap<string, number>) => setPicked((now) => ({ key, picks: change(now.key === key ? now.picks : NONE) })), [key]);
  /** Гараар нээсэн, хаасан өдрүүд. Хайлт, холбоосоор өөрөө нээгдсэнийг ч хааж болно. */
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});
  const [goods, setGoods] = useState<Readonly<Record<string, { version: number; row: R | null }>>>({});
  const [goodsError, setGoodsError] = useState<string | null>(null);
  const requests = useRef(0), asked = useRef<Set<string>>(new Set()), typed = useRef({ key, scope: q.trim().slice(0, 80) }), loaded = useRef<string | null>(null);
  const scope = q.trim().slice(0, 80), wish = JSON.stringify([key, scope, refresh]);

  const load = useCallback(async () => {
    const request = ++requests.current;
    loaded.current = null;
    setLoading(true);
    setError(null);
    try {
      const next = await fetchDays({ q: scope || undefined });
      if (request !== requests.current) return;
      loaded.current = wish;
      setData({ key, scope, version: request, page: next });
      setGoodsError(null);
      const here = new Map(goodsOf(next.days).map((one) => [one.id, one.qty]));
      // Сонгосон бараа энэ хооронд өөр шатанд орсон бол сонголтоос гарна. Хайлтаар нуугдсан нь үлдэнэ.
      setPicks((now) => (now.size === 0 ? now : new Map([...now].flatMap(([id, qty]): [string, number][] => (here.has(id) ? [[id, here.get(id)!]] : scope || next.more ? [[id, qty]] : [])))));
    } catch (e) {
      if (request === requests.current) setError(message(e));
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [fetchDays, key, scope, wish, setPicks]);
  useEffect(() => {
    if (!visible) return;
    const current = requests, wait = typed.current.key === key && typed.current.scope !== scope;
    typed.current = { key, scope };
    // Дэлгэрэнгүйгээс буцахад ачаалсан жагсаалт хэвээр. Дундуур нь тасарсан бол дахин.
    if (loaded.current === wish) return;
    const timer = setTimeout(load, wait ? SEARCH_WAIT_MS : 0);
    return () => { clearTimeout(timer); current.current++; };
  }, [load, key, scope, wish, visible]);

  const loadMore = async () => {
    const oldest = data?.page.days.map((day) => day.day).filter((day): day is string => day !== null).at(-1);
    if (!data || !oldest) return;
    const request = requests.current;
    try {
      const next = await fetchDays({ q: scope || undefined, before: oldest });
      if (request === requests.current) setData({ ...data, page: { ...next, days: [...data.page.days, ...next.days] } });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    }
  };

  const days = useMemo(() => data?.page.days ?? [], [data]), at = data ? `${data.key}/${data.scope}` : "", found = Boolean(data?.scope) || openAll;
  /** Хайхад таарсан өдөр бүр, холбоосын бараатай өдөр өөрөө нээлттэй. */
  const isOpen = useCallback((day: CargoDay): boolean => toggled[`${at}/${dayId(day.day)}`] ?? (found || (good !== "" && day.goods.some((one) => isGood(one.id, good)))), [toggled, at, found, good]);
  const toggle = (day: CargoDay) => setToggled((now) => ({ ...now, [`${at}/${dayId(day.day)}`]: !isOpen(day) }));

  const version = data?.version ?? 0;
  const wanted = useMemo(() => [...new Set([...days.filter(isOpen).flatMap((day) => day.goods.map((one) => one.id)), ...(keepPicked ? picks.keys() : [])])].join(","), [days, isOpen, picks, keepPicked]);
  const fetchGoods = useCallback(async (ids: string[]) => {
    for (const id of ids) asked.current.add(`${version}/${id}`);
    setGoodsError(null);
    await Promise.all(chunksOf(ids, CHUNK).map(async (chunk) => {
      try {
        const rows = new Map((await ask(chunk)).map((row) => [idOf(row), row]));
        setGoods((now) => ({ ...now, ...Object.fromEntries(chunk.filter((id) => (now[id]?.version ?? 0) <= version).map((id) => [id, { version, row: rows.get(id) ?? null }])) }));
      } catch (e) {
        for (const id of chunk) asked.current.delete(`${version}/${id}`);
        setGoodsError(message(e));
      }
    }));
  }, [ask, version]);
  const missing = useCallback(() => wanted.split(",").filter((id) => id && !asked.current.has(`${version}/${id}`)), [wanted, version]);
  useEffect(() => {
    if (version === 0) return;
    const ids = missing();
    if (ids.length === 0) return;
    // Хайлт бичих, олныг чагтлах зуур нэг хүсэлт болно.
    const timer = setTimeout(() => void fetchGoods(ids), 0);
    return () => clearTimeout(timer);
  }, [missing, fetchGoods, version]);

  const pick = useCallback((rows: readonly { id: string; qty: number }[], on: boolean) => setPicks((now) => { const next = new Map(now); for (const { id, qty } of rows) if (on) next.set(id, qty); else next.delete(id); return next; }), [setPicks]);
  const all = useMemo(() => goodsOf(days), [days]);
  return {
    days, page: data?.page ?? null, more: data?.page.more ?? false, scope: data?.scope ?? "", ready: data !== null, fresh: data?.key === key && data.scope === scope && !loading, loading, error, load, loadMore,
    isOpen, toggle, picks, pick, clear: () => setPicks(() => NONE),
    /** Дэлгэцэд гарсан бүх бараа. */
    all, chosen: [...picks].map(([id, qty]) => ({ id, qty })),
    goods, stale: (id: string) => (goods[id]?.version ?? version) !== version, goodsError, retryGoods: () => fetchGoods(missing()),
  };
}
export type DayListState<R extends Row, P extends DayPage = DayPage> = ReturnType<typeof useDayList<R, P>>;
