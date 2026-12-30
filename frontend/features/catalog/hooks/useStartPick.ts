"use client";

import { useCallback, useState } from "react";
import { canDelay, type ReleaseRow } from "../releases";
import type { StartMode } from "../components/StartBar";

/** Урьдчилсан захиалгыг олноор нь эхлүүлэх сонголт. `rows` — одоо харагдаж байгаа мөрүүд, `null` бол сонгохгүй хуудас. */
export function useStartPick(rows: ReleaseRow[] | null) {
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  /** `key` солигдоход самбар шинэ сонголтоороо нээгдэнэ. */
  const [start, setStart] = useState<{ mode: StartMode; key: number }>({ mode: null, key: 0 });
  // Захиалга орсон, дэлгүүрт гарсан гаргалтад энд хийх үйлдэл байхгүй.
  const pickable = (rows ?? []).filter(({ round }) => canDelay(round) || round.status !== "ACTIVE");
  const setMode = useCallback((mode: StartMode) => setStart((old) => ({ mode, key: old.key + 1 })), []);
  const pick = useCallback((next: (old: ReadonlySet<string>) => Iterable<string>, mode: StartMode = null) => { setIds((old) => new Set(next(old))); setMode(mode); }, [setMode]);
  const toggle = useCallback((id: string) => pick((old) => (old.has(id) ? [...old].filter((other) => other !== id) : [...old, id])), [pick]);
  /** «Цагаа солих»: зөвхөн энэ бараа, маягт шууд нээгдэнэ. */
  const retime = useCallback((id: string) => pick(() => [id], "time"), [pick]);
  return {
    pickable,
    // Хайлтаар харагдахгүй болсон бараанд үйлдэл хийхгүй.
    chosen: pickable.filter((row) => ids.has(row.round.id)),
    start, setMode, toggle, retime,
    all: (on: boolean) => pick(() => (on ? pickable.map((row) => row.round.id) : [])),
    drop: (gone: string[] | null) => pick((old) => (gone ? [...old].filter((id) => !gone.includes(id)) : [])),
  };
}
