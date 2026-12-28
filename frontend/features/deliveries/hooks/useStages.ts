import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { rememberCounts } from "@/lib/workspaceCounts";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { CourierBoard, DeliveryStage, StageDelivery, StageMeta, StageResult } from "@/types";

const messageOf = (e: unknown, fallback = "Ачаалж чадсангүй.") => (e instanceof ApiError ? e.message : fallback);
/** Нэг удаад цөөнийг илгээнэ: хэдэн зуун хүргэлт ч сервер дээр хугацаандаа багтана. */
const PART = 50;
export async function inParts<T>(rows: T[], send: (part: T[]) => Promise<StageResult>): Promise<StageResult> {
  const all: StageResult = { done: [], failed: [] };
  for (let i = 0; i < rows.length; i += PART) {
    const one = await send(rows.slice(i, i + PART));
    all.done.push(...one.done);
    all.failed.push(...one.failed);
  }
  return all;
}
type List = StageMeta & { stage: DeliveryStage; page: number; rows: StageDelivery[] };

/** Хүргэлтийн нэг шат. Дэлгэц дээрх мөр сонгосон шатных мөн эсэхийг `fresh` хэлнэ: өөр шатных байхад юу ч хийхгүй. */
export function useStages() {
  const [raw] = useWorkspaceQuery("stage");
  const stage: DeliveryStage = raw === "out" || raw === "done" ? raw : "prepare";
  const [list, setList] = useState<List | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  /** Тооллого шинэ минут бүрд урагшилна. */
  const [now, setNow] = useState(() => Date.now());
  const request = useRef(0);
  const load = useCallback(async (page = 1) => {
    const current = ++request.current;
    setLoading(true);
    setError(null);
    try {
      const next = await adminApi.deliveryStage(stage, page);
      if (current !== request.current) return;
      setNow(Date.now());
      rememberCounts({ deliveries: next.counts.prepare });
      setList((before) => ({ ...next, stage, page, rows: page > 1 && before?.stage === stage ? [...before.rows, ...next.rows.filter((row) => !before.rows.some((old) => old.id === row.id))] : next.rows }));
    } catch (e) {
      if (current === request.current) setError(messageOf(e));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, [stage]);
  useEffect(() => {
    const requests = request, cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [load]);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);

  const [board, setBoard] = useState<CourierBoard | null>(null);
  const [boardError, setBoardError] = useState<string | null>(null);
  const loadBoard = useCallback(async () => {
    setBoardError(null);
    try { setBoard(await adminApi.couriers()); } catch (e) { setBoardError(messageOf(e)); }
  }, []);
  useEffect(() => deferEffect(() => { void loadBoard(); }), [loadBoard]);

  /** Нэг мөрийн алдаа мөрөндөө, олныхыг дээр нь кодоор: цуцлагдсан захиалга жагсаалтад байхгүй байж болно. */
  const [failures, setFailures] = useState<Readonly<Record<string, string>>>({});
  const [problems, setProblems] = useState<StageResult["failed"]>([]);
  const fail = (id: string, message: string | null) => setFailures((all) => { const next = { ...all }; if (message) next[id] = message; else delete next[id]; return next; });
  /** Болсон нь жагсаалтаас шууд гарна, болоогүй нь шалтгаантайгаа үлдэнэ. */
  const apply = async (result: StageResult, single = false) => {
    if (single) for (const row of result.failed) fail(row.id, row.message);
    else setProblems(result.failed);
    setList((before) => before && { ...before, rows: before.rows.filter((row) => !result.done.includes(row.id)) });
    await load();
  };
  const saveCourier = async (row: StageDelivery, courierId: string | null): Promise<void> => {
    fail(row.id, null);
    try {
      const saved = await adminApi.updateDelivery(row.id, { courierId });
      setList((before) => before && { ...before, rows: before.rows.map((entry) => (entry.id === row.id ? { ...entry, courierId: saved.courierId, courierName: saved.courierName, courierManual: saved.courierManual } : entry)) });
    } catch (e) {
      fail(row.id, messageOf(e, "Хадгалж чадсангүй."));
    }
  };
  const bringBack = async (id: string): Promise<boolean> => {
    fail(id, null);
    try {
      await adminApi.returnDelivery(id);
      await apply({ done: [id], failed: [] }, true);
      return true;
    } catch (e) {
      fail(id, messageOf(e, "Хадгалж чадсангүй."));
      return false;
    }
  };
  const setBusy = async (busy: boolean) => {
    const saved = await adminApi.setDeliveryBusy(busy);
    setList((before) => before && { ...before, busy: saved.busy });
  };
  return { stage, list, fresh: list?.stage === stage && !loading, loading, error, load, now, board, boardError, loadBoard, failures, fail, problems, setProblems, apply, saveCourier, bringBack, setBusy };
}
