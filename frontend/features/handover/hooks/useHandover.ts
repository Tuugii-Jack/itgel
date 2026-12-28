"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useOnKeyChange } from "@/lib/syncKey";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { useWide } from "@/lib/useWide";
import { rememberCounts } from "@/lib/workspaceCounts";
import type { AdminOrderRow, HandoverCustomer } from "@/types";
import { customerTarget, orderTarget, type GiveTarget } from "../target";

type Pending = { rows: AdminOrderRow[]; page: number; pages: number; total: number };
type Result = { order: GiveTarget; people?: undefined } | { people: HandoverCustomer[]; order?: undefined };

/** «PH-ABC123», эсвэл QR-ийн холбоос дотор байгаа код. */
export const orderCodeOf = (raw: string): string => /PH-[A-Z0-9]{6}/.exec(raw.toUpperCase())?.[0] ?? raw.trim().slice(0, 80);
const message = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

/** Хэнд олгож байгаа нь URL-д: `scan` — уншуулсан QR: тэр хүний бүх бараа, `code` — захиалга, `q` — хайсан нэр утас, `customer` — олдсон хүмүүсээс сонгосон нь. */
export const openTarget = (values: { scan?: string; code?: string; q?: string; customer?: string }, replace = false) =>
  updateWorkspaceQuery({ scan: values.scan ?? null, code: values.code ?? null, q: values.q ?? null, customer: values.customer ?? null }, replace);

export function useHandover(active: boolean) {
  const wide = useWide();
  const [scan] = useWorkspaceQuery("scan");
  const [code] = useWorkspaceQuery("code");
  const [q] = useWorkspaceQuery("q");
  const [customerId] = useWorkspaceQuery("customer");
  const wanted = scan ? `scan:${orderCodeOf(scan)}` : code ? `code:${orderCodeOf(code)}` : q.trim().length > 1 ? `q:${q.trim()}` : "";

  const [pending, setPending] = useState<Pending | null>(null);
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [looking, setLooking] = useState(false);
  const [lookError, setLookError] = useState<string | null>(null);
  const listRequest = useRef(0);
  const lookRequest = useRef(0);

  // Өөр хүн сонгомогц өмнөх хүний бараа дэлгэцэнд үлдэхгүй: андуурч олгох боломжгүй.
  useOnKeyChange(wanted, () => {
    setResult(null);
    setLookError(null);
    setLooking(Boolean(wanted));
  });

  const loadPending = useCallback(async () => {
    const request = ++listRequest.current;
    setListLoading(true);
    setListError(null);
    try {
      const { data, meta } = await adminApi.orders({ status: "ARRIVED", pageSize: 100 });
      if (request !== listRequest.current) return;
      const total = meta?.total ?? data.length;
      setPending({ rows: data, page: 1, pages: meta?.pages ?? 1, total });
      rememberCounts({ handover: total });
    } catch (e) {
      if (request === listRequest.current) setListError(message(e, "Ачаалж чадсангүй."));
    } finally {
      if (request === listRequest.current) setListLoading(false);
    }
  }, []);

  const loadMore = async () => {
    if (!pending) return;
    const request = listRequest.current;
    try {
      const { data, meta } = await adminApi.orders({ status: "ARRIVED", pageSize: 100, page: pending.page + 1 });
      if (request !== listRequest.current) return;
      const seen = new Set(pending.rows.map((row) => row.id));
      setPending({ rows: [...pending.rows, ...data.filter((row) => !seen.has(row.id))], page: pending.page + 1, pages: meta?.pages ?? pending.pages, total: meta?.total ?? pending.total });
    } catch (e) {
      if (request === listRequest.current) setListError(message(e, "Ачаалж чадсангүй."));
    }
  };

  /** Зөвхөн уншина. Амжилтгүй бол дэлгэц дээрх нь хэвээр. */
  const look = useCallback(async () => {
    if (!wanted) return false;
    const request = ++lookRequest.current;
    setLooking(true);
    setLookError(null);
    try {
      const value = wanted.slice(wanted.indexOf(":") + 1);
      const next: Result = wanted.startsWith("code:") ? { order: orderTarget(await adminApi.handoverLookup(value)) } : { people: await adminApi.handoverCustomer(wanted.startsWith("scan:") ? { code: value } : { q: value }) };
      if (request !== lookRequest.current) return false;
      setResult(next);
      return true;
    } catch (e) {
      if (request === lookRequest.current) setLookError(message(e, "Хайж чадсангүй."));
      return false;
    } finally {
      if (request === lookRequest.current) setLooking(false);
    }
  }, [wanted]);

  useEffect(() => {
    const requests = lookRequest;
    const cancel = deferEffect(() => { void look(); });
    return () => { cancel(); requests.current++; };
  }, [look]);

  // Сонгогдсон хүн: ганц олдсон бол шууд, олон бол URL дахь нь.
  const person = result?.people && (result.people.length === 1 ? result.people[0] : result.people.find((entry) => entry.id === customerId));
  const target = result?.order ?? (person ? customerTarget(person) : null);
  const people = result?.people && !person ? result.people : null;
  /** Утсанд нэг хүний бараа бүтэн дэлгэцээр: жагсаалтыг тэр хооронд татахгүй. */
  const listVisible = active && (wide || (!target && !code && !scan));
  const listed = useRef(false);
  useEffect(() => {
    if (!listVisible || listed.current) return;
    return deferEffect(() => {
      listed.current = true;
      void loadPending();
    });
  }, [listVisible, loadPending]);

  /** Олгосны дараа: жагсаалт дахин харагдахад шинэчлэгдсэн байна. */
  const reloadPending = () => {
    listed.current = true;
    return loadPending();
  };

  return { wide, scan, code, q, customerId, wanted, pending, listLoading, listError, loadPending, reloadPending, loadMore, target, people, looking, lookError, look, listVisible };
}
