import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { CustomerDetail } from "../form";

type Source = { customer: (id: string) => Promise<unknown> };

/** Нэг хэрэглэгч. `source` — лизингийн порталд түүний API. Дахин уншихад дэлгэц дээрх нь үлдэнэ. */
export function useCustomer(id: string, source: Source = adminApi) {
  const [data, setData] = useState<CustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setError(null);
    try {
      const detail = await source.customer(id);
      if (request === generation.current) setData(detail as CustomerDetail);
    } catch (e) {
      if (request === generation.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, [id, source]);
  useEffect(() => {
    const requests = generation;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [load]);

  /** Хариу нь шинэ мэдээлэл: дахин татахгүй. */
  const save = async (body: Parameters<typeof adminApi.updateCustomer>[1]) => {
    const saved = await adminApi.updateCustomer(id, body);
    setData((current) => current && { ...current, ...saved });
  };
  return { data, loading, error, load, save };
}
