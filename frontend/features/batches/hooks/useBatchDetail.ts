"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { orderReplyLost } from "@/lib/orderAttempt";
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
  /** Захиалгыг нь нэг удаа асуусан: хариу нь ирээгүй байхад үйлдэл хийсэн ч дараагийн шинэчлэлт захиалгатайгаа ирнэ. */
  const wantsOrders = useRef(false);

  /** `quiet` — үйлдлийн алдааны дараах шинэчлэл: өөрөө алдаа гаргахгүй. Шинэ мэдээлэл ирсэн бол `true`. */
  const load = useCallback(async (orders = wantsOrders.current, quiet = false): Promise<boolean> => {
    const request = ++requests.current;
    if (orders) wantsOrders.current = true;
    setLoading(true);
    setError(null);
    try {
      const next = await adminApi.batch(batchId, orders ? undefined : { slim: "1" });
      if (request !== requests.current) return false;
      got.current = orders ? "full" : "slim";
      setBatch(next);
      setHasOrders(orders);
      return true;
    } catch (e) {
      if (request === requests.current && !quiet) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
      return false;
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
      const message = e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.";
      // Хариу ирээгүй бол болсон байж магадгүй, 409 бол өөр хүн түрүүлсэн: дахин дарахаас нь өмнө одоогийн байдлыг харуулна.
      const lost = orderReplyLost(e), changed = e instanceof ApiError && e.status === 409;
      const seen = (lost || changed) && (await load(undefined, true));
      if (seen) onListChanged();
      setFailure({ key, message: lost && seen ? `${message} Багцыг дахин уншлаа: болсон эсэхийг хараад, болоогүй бол дахин дарна уу.` : message });
      return false;
    }
    onListChanged();
    await load();
    return true;
  }, [load, onListChanged]);

  return { batch, setBatch, hasOrders, loading, error, load, run, failureOf: (key: string) => (failure?.key === key ? failure.message : undefined) };
}
