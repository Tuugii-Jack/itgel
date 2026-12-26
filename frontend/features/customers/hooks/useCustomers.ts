import { useCallback } from "react";
import { adminApi } from "@/lib/api";
import { usePagedList } from "@/lib/usePagedList";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminCustomer } from "@/types";

const PAGE_SIZE = 100;
type Source = { customers: typeof adminApi.customers };

/** Хэрэглэгчдийн жагсаалт. `source` — лизингийн порталд түүний API. Нэг хүний хуудас нээлттэй бол (`visible` = false) татахгүй. */
export function useCustomers(visible: boolean, source: Source = adminApi) {
  const [q] = useWorkspaceQuery("q", "", true);
  const [phone] = useWorkspaceQuery("phone");
  const unverified = phone === "unverified";
  const key = JSON.stringify({ q: q.trim() || undefined, phone: unverified ? "unverified" : undefined });
  const fetchPage = useCallback((filters: string, page: number) => source.customers({ ...(JSON.parse(filters) as { q?: string; phone?: string }), page, pageSize: PAGE_SIZE }), [source]);
  return { q, unverified, ...usePagedList<AdminCustomer>(key, fetchPage, visible) };
}
