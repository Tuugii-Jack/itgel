import { useCallback, useState } from "react";
import { adminApi } from "@/lib/api";
import { usePagedList } from "@/lib/usePagedList";
import type { PeopleMeta, PeopleSub, PeopleTab } from "@/types";

export type PeopleFilters = { tab: PeopleTab; sub: PeopleSub | null; q: string };

/** Хүний жагсаалт, цэсний тоо. Цэс солиход өмнөх мөр шинийг иртэл бүдгэрч үлдэнэ. */
export function usePeople({ tab, sub, q }: PeopleFilters, visible: boolean) {
  const key = JSON.stringify({ tab, sub: sub ?? undefined, q: q || undefined });
  const [found, setFound] = useState<{ q: string; tab: PeopleTab; meta: PeopleMeta } | null>(null);
  const fetchPage = useCallback(async (wanted: string, page: number) => {
    const asked = JSON.parse(wanted) as { tab: PeopleTab; sub?: PeopleSub; q?: string };
    const { data, meta } = await adminApi.orderPeople({ ...asked, page, pageSize: 30 });
    setFound({ q: asked.q ?? "", tab: asked.tab, meta });
    return { data: data.map((row) => ({ ...row, id: row.customer.id })), meta };
  }, []);
  const page = usePagedList(key, fetchPage, visible);
  // Тоо нь яг энэ хайлтынх байж гарна: өмнөх хайлтынхыг харуулахгүй.
  const mine = found?.q === q ? found : null;
  return { ...page, counts: mine?.meta.counts ?? null, subs: mine?.tab === tab ? mine.meta.subs : null };
}
export type People = ReturnType<typeof usePeople>;
