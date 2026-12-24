"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { AdminBatchDetail } from "@/types";

/**
 * Нэг багц. Захиалгын жагсаалт хүнд тул «Захиалга» хэсэг нээгдэхэд л (`withOrders`) татна. Дэлгэрэнгүй захиалга нээлттэй
 * үед (`visible` биш) багц дэлгэцэнд хэвээр хадгалагдана: оруулж байсан тоо арилахгүй.
 */
export function useBatchDetail(batchId: string, { withOrders, visible, onListChanged }: { withOrders: boolean; visible: boolean; onListChanged: () => void }) {
  const [batch, setBatch] = useState<AdminBatchDetail | null>(null);
  const [hasOrders, setHasOrders] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const requests = useRef(0);
  const got = useRef<"slim" | "full" | null>(null);

  const load = useCallback(async (orders = got.current === "full") => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const next = await adminApi.batch(batchId, orders ? undefined : { slim: "1" });
      if (request !== requests.current) return;
      got.current = orders ? "full" : "slim";
      setBatch(next);
      setHasOrders(orders);
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, [batchId]);

  useEffect(() => {
    if (!visible || got.current === "full" || (got.current === "slim" && !withOrders)) return;
    const current = requests;
    const cancel = deferEffect(() => { void load(withOrders); });
    return () => { cancel(); current.current++; };
  }, [load, visible, withOrders]);

  /** Үйлдэл: алдаа нь `failure`-т тухайн товчны түлхүүрээр. Амжилттай бол багц, дараа нь жагсаалт шинэчлэгдэнэ. */
  const run = useCallback(async (key: string, action: () => Promise<unknown>): Promise<boolean> => {
    setFailure(null);
    try {
      await action();
    } catch (e) {
      setFailure({ key, message: e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй." });
      return false;
    }
    onListChanged();
    await load();
    return true;
  }, [load, onListChanged]);

  return { batch, setBatch, hasOrders, loading, error, load, run, failureOf: (key: string) => (failure?.key === key ? failure.message : undefined) };
}
