"use client";

import { useState } from "react";
import { Button, Confirm, ErrorNote, LinkButton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { startTime } from "@/lib/starting";
import { useToast } from "@/lib/toast";
import { canDelay, canStartNow, MAX_START, type ReleaseRow } from "../releases";
import { startAtOf, startDraft, StartFields, startProblem } from "./StartFields";

/** `time` — «Цаг тавих» маягт, `now` — «Одоо эхлэх» асуулт. */
export type StartMode = "time" | "now" | null;
const names = (rows: ReleaseRow[]) => `${rows.slice(0, 3).map((row) => `«${row.product.name}»`).join(", ")}${rows.length > 3 ? ` болон ${rows.length - 3} бараа` : ""}`;
/** Бүгд ижил бол тэр утга. */
const common = <T,>(values: T[]): T | undefined => (values.every((value) => value === values[0]) ? values[0] : undefined);

/** Сонгосон урьдчилсан захиалгуудыг нэг дор эхлүүлэх, эхлэх цагийг нь тавих. Утсанд доод талд. `mode`-ийг `key`-ээр шинээр нээнэ. */
export function StartBar({ rows, mode, onMode, now, locked, onDrop, onDone }: {
  rows: ReleaseRow[]; mode: StartMode; onMode: (mode: StartMode) => void; now: Date; locked: boolean;
  /** Сонголтоос хасах, `null` бол бүгдийг. */
  onDrop: (ids: string[] | null) => void; onDone: () => Promise<unknown>;
}) {
  const toast = useToast();
  const [draft, setDraft] = useState(() => ({ ...startDraft({ startAt: common(rows.map((row) => row.round.startAt ?? null)), showBeforeStart: common(rows.map((row) => row.round.showBeforeStart ?? false)) }), on: true }));
  const [error, setError] = useState<{ text: string; ids: string[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const many = rows.length > MAX_START, taken = rows.filter((row) => !canDelay(row.round)), drafts = rows.filter((row) => row.round.status !== "ACTIVE").length;
  const startable = rows.some((row) => canStartNow(row.round, now));
  const closeAt = rows.map((row) => row.round.closeAt!).sort()[0] ?? null;
  const problem = startProblem(draft, closeAt);

  const send = async (startAt: string | null) => {
    setError(null);
    setSaving(true);
    try {
      await adminApi.startRounds({ ids: rows.map((row) => row.round.id), startAt, ...(startAt && { showBeforeStart: draft.show }) });
      toast.success(startAt ? `${rows.length} бараа ${startTime(startAt, Date.now()).toLowerCase()} өөрөө эхэлнэ.` : `${rows.length} бараа эхэллээ.`);
      onDrop(null);
      await onDone();
    } catch (e) {
      const ids = e instanceof ApiError ? (e.details as { ids?: string[] } | undefined)?.ids : undefined;
      setError({ text: e instanceof ApiError ? e.message : "Хадгалж чадсангүй. Дахин оролдоно уу.", ids: ids && ids.length < rows.length ? ids : [] });
    } finally {
      setSaving(false);
    }
  };
  const published = (when: string) => (drafts > 0 ? `${drafts} нь одоо ноорог, эсвэл нуусан: ${when} дэлгүүрт гарна.` : null);

  return (
    <div data-bottom-bar role="region" aria-label="Сонгосон бараа" className="z-20 mb-3 rounded-[14px] border border-secondary bg-bg px-4 py-3 max-lg:fixed max-lg:inset-x-3 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] max-lg:mb-0 max-lg:max-h-[calc(100dvh-7rem)] max-lg:overflow-y-auto lg:sticky lg:top-[88px] lg:mx-5">
      {mode === "now" ? (
        <Confirm question={`${rows.length} барааны захиалгыг одоо эхлүүлэх үү?`} yes="Одоо эхлэх" no="Болих" busyText="Эхлүүлж байна…" onNo={() => { setError(null); onMode(null); }} onYes={() => send(null)}>{names(rows)}. Дэлгүүрт шууд захиалж болно. {published("шууд")}</Confirm>
      ) : mode === "time" ? (
        <fieldset disabled={saving} className="m-0 min-w-0 border-0 p-0">
          <div className="mb-3 text-[17px] leading-[1.35] font-bold text-secondary wrap-anywhere">{rows.length > 1 ? `${rows.length} бараа хэзээ эхлэх вэ?` : `${names(rows)} хэзээ эхлэх вэ?`}</div>
          <StartFields value={draft} onChange={(next) => { setError(null); setDraft({ ...next, on: true }); }} />
          {drafts > 0 && <p className="mt-2 mb-0 text-[15px] text-ink-2">{published(draft.show ? "шууд" : "цагтаа")}</p>}
          {problem && <p className="mt-2 mb-0 text-[15px] text-danger">{problem}</p>}
          <div className="mt-3.5 flex flex-wrap gap-2.5">
            <Button disabled={Boolean(problem) || locked} busyText="Хадгалж байна…" onClick={() => send(startAtOf(draft))} className="max-lg:flex-1">Цаг тавих</Button>
            <Button variant="outline" disabled={saving} onClick={() => { setError(null); onMode(null); }}>Болих</Button>
          </div>
        </fieldset>
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
          <span className="tnum mr-auto min-w-0 text-[16px] font-bold text-secondary">
            {rows.length} бараа сонгосон
            {many && <span className="block text-[15px] font-normal text-danger">Нэг удаад {MAX_START} хүртэл барааг эхлүүлнэ.</span>}
            {taken.length > 0 && <span className="block text-[15px] font-normal text-ink-2 wrap-anywhere">{names(taken)}: захиалга орсон тул цаг тавихгүй.</span>}
          </span>
          <LinkButton onClick={() => onDrop(null)}>Болих</LinkButton>
          <div className="flex gap-2.5 max-lg:w-full max-lg:*:flex-1">
            <Button size="sm" variant="outline" className="min-h-12!" disabled={locked || many || !startable} onClick={() => onMode("now")}>Одоо эхлэх</Button>
            <Button size="sm" className="min-h-12!" disabled={locked || many || taken.length > 0} onClick={() => onMode("time")}>Цаг тавих</Button>
          </div>
        </div>
      )}
      {error && <div className="mt-3"><ErrorNote>{error.text}{error.ids.length > 0 && <> <LinkButton onClick={() => { onDrop(error.ids); setError(null); onMode(null); }}>Сонголтоос хасах</LinkButton></>}</ErrorNote></div>}
    </div>
  );
}
