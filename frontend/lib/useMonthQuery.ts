"use client";

import { dayKey } from "@/lib/format";
import { parseMonth } from "@/lib/month";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";

/** Сар нь URL-д. Сар солиход өдрийн сонголт хүчингүй болох тул дуудагч өөрөө цэвэрлэнэ. */
export function useMonthQuery() {
  const [raw] = useWorkspaceQuery("month");
  const today = dayKey(new Date());
  return { ...parseMonth(raw, today), today };
}
