"use client";

import { useCallback, useEffect, useState } from "react";
import { Section } from "@/components/admin/Section";
import { Button, Empty, ErrorNote, Skeleton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { dayTimeLabel, recentLabel } from "@/lib/format";
import type { AuditLog } from "@/types";
import { historyLine } from "../history";

const when = (at: string) => { const text = recentLabel(at); return text.includes(":") ? text : dayTimeLabel(at); };

/** Сүүлийн 50 өөрчлөлт. Анх нээхэд татна. */
export function HistorySection({ staff }: { staff: { id: string; name: string }[] }) {
  const [logs, setLogs] = useState<AuditLog[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    setError(null);
    try {
      setLogs(await adminApi.audit({ limit: 50 }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, []);
  useEffect(() => deferEffect(() => { void load(); }), [load]);
  return (
    <Section title="Өөрчлөлтийн түүх" aside={logs && <Button size="sm" variant="outline" onClick={load}>Шинэчлэх</Button>}>
      {error && <ErrorNote onRetry={load}>{error}</ErrorNote>}
      {!logs ? !error && <Skeleton className="h-[320px]" /> : logs.length === 0 ? <Empty>Бичилт алга.</Empty> : (
        <ul className="m-0 list-none p-0">
          {logs.map((log) => {
            const { who, what } = historyLine(log, staff);
            return (
              <li key={log.id} className="grid gap-x-4 gap-y-0.5 border-t border-line py-3 text-[16px] md:grid-cols-[170px_minmax(0,1fr)]">
                <span className="tnum text-[15px] text-ink-2">{when(log.createdAt)}</span>
                <span className="wrap-anywhere"><strong className="font-semibold">{who}</strong>, {what}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}
