"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import type { ArrivedGood, CargoDay, CargoStage, OrdersByProductRow, TransitGood } from "@/types";
import { chunksOf, dayId, goodsOf, isGood } from "../lib/cargo";

type Good = { print: OrdersByProductRow; transit: TransitGood; arrived: ArrivedGood };
type Days = { scope: string; version: number; days: CargoDay[]; more: boolean };
const SEARCH_WAIT_MS = 300;
/** Нэг хүсэлтийн бараа: хаяг нь хэт урт болохгүй. */
const CHUNK = 80;
const NONE: ReadonlyMap<string, number> = new Map();
const idOf = (row: { roundId: string; id?: string }) => row.id ?? row.roundId;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

/**
 * «Хэвлэх», «Замд», «Ирсэн»-ий жагсаалт. Эхлээд өдрийн хаалттай мөрүүд, барааг нь өдрийг нээх, сонгоход л татна. Дахин ачаалахад хуучин нь бүдгэрч
 * үлдэнэ. `good` — холбоосоор ирсэн гаргалт: өдрийг нь нээнэ, «Ирсэн»-д зөвхөн түүний ирэлтүүд. `refresh` өсөхөд дахин ачаална.
 */
export function useCargoList<S extends CargoStage>(stage: S, q: string, good: string, refresh: number) {
  const [data, setData] = useState<Days | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Сонгосон бараа, ширхэг. Өөр зүйл хайхад ч хэвээр: олон өдрийн барааг нэг нэгээр нь хайж чагтална. */
  const [picks, setPicks] = useState<ReadonlyMap<string, number>>(NONE);
  /** Гараар нээсэн, хаасан өдрүүд. Хайлт, холбоосоор өөрөө нээгдсэнийг ч хааж болно. */
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});
  const [goods, setGoods] = useState<Readonly<Record<string, { version: number; row: Good[S] | null }>>>({});
  const [goodsError, setGoodsError] = useState<string | null>(null);
  const requests = useRef(0), asked = useRef<Set<string>>(new Set()), typed = useRef(q);
  const scope = q.trim().slice(0, 80), only = stage === "arrived" ? good || undefined : undefined;

  const load = useCallback(async () => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const next = await adminApi.cargoDays(stage, { q: scope || undefined, good: only });
      if (request !== requests.current) return;
      setData({ scope, version: request, ...next });
      setGoodsError(null);
      const here = new Map(goodsOf(next.days).map((one) => [one.id, one.qty]));
      // Сонгосон бараа энэ хооронд өөр шатанд орсон бол сонголтоос гарна. Хайлтаар нуугдсан нь үлдэнэ.
      setPicks((now) => (now.size === 0 ? now : new Map([...now].flatMap(([id, qty]): [string, number][] => (here.has(id) ? [[id, here.get(id)!]] : scope || next.more ? [[id, qty]] : [])))));
    } catch (e) {
      if (request === requests.current) setError(message(e));
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [stage, scope, only]);
  useEffect(() => {
    const current = requests, wait = typed.current !== scope;
    typed.current = scope;
    const timer = setTimeout(load, wait ? SEARCH_WAIT_MS : 0);
    return () => { clearTimeout(timer); current.current++; };
  }, [load, scope, refresh]);

  const loadMore = async () => {
    const oldest = data?.days.map((day) => day.day).filter((day): day is string => day !== null).at(-1);
    if (!data || !oldest) return;
    const request = requests.current;
    try {
      const next = await adminApi.cargoDays(stage, { q: scope || undefined, good: only, before: oldest });
      if (request === requests.current) setData({ ...data, days: [...data.days, ...next.days], more: next.more });
    } catch (e) {
      if (request === requests.current) setError(message(e));
    }
  };

  const days = useMemo(() => data?.days ?? [], [data]);
  /** Хайхад таарсан өдөр бүр, холбоосын бараатай өдөр өөрөө нээлттэй. */
  const isOpen = useCallback((day: CargoDay): boolean => toggled[`${data?.scope ?? ""}/${dayId(day.day)}`] ?? (Boolean(data?.scope) || (good !== "" && day.goods.some((one) => isGood(one.id, good)))), [toggled, data?.scope, good]);
  const toggle = (day: CargoDay) => setToggled((now) => ({ ...now, [`${data?.scope ?? ""}/${dayId(day.day)}`]: !isOpen(day) }));

  const version = data?.version ?? 0;
  const wanted = useMemo(() => [...new Set([...days.filter(isOpen).flatMap((day) => day.goods.map((one) => one.id)), ...(stage === "transit" ? picks.keys() : [])])].join(","), [days, isOpen, picks, stage]);
  const fetchGoods = useCallback(async (ids: string[]) => {
    for (const id of ids) asked.current.add(`${version}/${id}`);
    setGoodsError(null);
    await Promise.all(chunksOf(ids, CHUNK).map(async (chunk) => {
      try {
        const rows = new Map((await adminApi.cargoGoods(stage, chunk)).map((row) => [idOf(row), row]));
        setGoods((now) => ({ ...now, ...Object.fromEntries(chunk.filter((id) => (now[id]?.version ?? 0) <= version).map((id) => [id, { version, row: rows.get(id) ?? null }])) }));
      } catch (e) {
        for (const id of chunk) asked.current.delete(`${version}/${id}`);
        setGoodsError(message(e));
      }
    }));
  }, [stage, version]);
  const missing = useCallback(() => wanted.split(",").filter((id) => id && !asked.current.has(`${version}/${id}`)), [wanted, version]);
  useEffect(() => {
    if (version === 0) return;
    const ids = missing();
    if (ids.length === 0) return;
    // Хайлт бичих, олныг чагтлах зуур нэг хүсэлт болно.
    const timer = setTimeout(() => void fetchGoods(ids), 0);
    return () => clearTimeout(timer);
  }, [missing, fetchGoods, version]);

  const pick = useCallback((rows: readonly { id: string; qty: number }[], on: boolean) => setPicks((now) => { const next = new Map(now); for (const { id, qty } of rows) if (on) next.set(id, qty); else next.delete(id); return next; }), []);
  const all = useMemo(() => goodsOf(days), [days]);
  return {
    days, more: data?.more ?? false, scope: data?.scope ?? "", ready: data !== null, fresh: data?.scope === scope && !loading, loading, error, load, loadMore,
    isOpen, toggle, picks, pick, clear: () => setPicks(NONE),
    /** Дэлгэцэд гарсан бүх бараа. */
    all, chosen: [...picks].map(([id, qty]) => ({ id, qty })),
    goods, stale: (id: string) => (goods[id]?.version ?? version) !== version, goodsError, retryGoods: () => fetchGoods(missing()),
  };
}
export type CargoList<S extends CargoStage> = ReturnType<typeof useCargoList<S>>;
