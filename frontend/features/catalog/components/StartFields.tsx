"use client";

import { Section } from "@/components/admin/Section";
import { ChoiceGroup, Input, Pressable, Toggle } from "@/components/ui";
import { datetimeLocalKey, dayKey, fromDatetimeLocal } from "@/lib/format";
import { dayAfter } from "@/lib/month";
import { hasStarted, startsOn, startTime } from "@/lib/starting";
import { useClosing } from "@/lib/useClosing";
import { LabelledInput } from "./ComboInputs";
import { joinClose, type CloseAt } from "./RoundFields";

const AHEAD = ["Өнөөдөр", "Маргааш", "2 хоног", "3 хоног"];
const START_TIME = "10:00";

/** `on` биш — шууд. `show` — эхлэхээс өмнө дэлгүүрт цагтай нь харуулна. */
export type StartDraft = { on: boolean; at: CloseAt; show: boolean };
export function startDraft(saved?: { startAt?: string | null; showBeforeStart?: boolean } | null, now = Date.now()): StartDraft {
  const on = Boolean(saved?.startAt && !hasStarted(saved.startAt, now));
  const [day, time] = on ? datetimeLocalKey(saved!.startAt!).split("T") : [dayAfter(dayKey(new Date(now)), 1), START_TIME];
  return { on, at: { day: day!, time: time! }, show: saved?.showBeforeStart ?? false };
}
/** Серверт очих цаг. Шууд, эсвэл дутуу бичсэн бол null. */
export function startAtOf({ on, at }: StartDraft): string | null {
  const local = on ? joinClose(at) : "";
  return local ? fromDatetimeLocal(local) : null;
}
/** Дутуу, буруу бол шалтгаан. `closeAt` — хамгийн түрүүнд хаагдах нь. */
export function startProblem(draft: StartDraft, closeAt: string | null, now = Date.now()): string | null {
  const startAt = startAtOf(draft);
  if (!draft.on) return null;
  if (!startAt) return "Эхлэх өдөр, цагаа сонгоно уу.";
  if (hasStarted(startAt, now)) return "Эхлэх цаг өнгөрсөн байна.";
  return closeAt && Date.parse(startAt) >= Date.parse(closeAt) ? "Эхлэх цаг хаагдах цагаас өмнө байх ёстой." : null;
}

const read = (startAt: string): string => (hasStarted(startAt, Date.now()) ? "" : `${startTime(startAt, Date.now())} өөрөө эхэлнэ`);

export function StartFields({ value, onChange }: { value: StartDraft; onChange: (value: StartDraft) => void }) {
  const today = dayKey(new Date()), { at } = value, startAt = startAtOf(value);
  const text = useClosing(startAt, read, startAt ? startsOn(startAt) : "");
  const set = (next: Partial<CloseAt>) => onChange({ ...value, at: { ...at, time: at.time || START_TIME, ...next } });
  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {AHEAD.map((label, ahead) => {
          const day = dayAfter(today, ahead);
          return <Pressable key={label} aria-pressed={at.day === day} onClick={() => set({ day })} className={`min-h-[48px] rounded-[11px] border-2 px-3.5 text-[16px] font-semibold lg:px-5 ${at.day === day ? "border-secondary bg-primary-soft" : "border-[#d6d3d1] bg-bg active:bg-primary-soft"}`}>{label}</Pressable>;
        })}
      </div>
      <div className="mt-3.5 grid max-w-[460px] grid-cols-[repeat(auto-fit,minmax(min(150px,100%),1fr))] gap-3.5">
        <LabelledInput label="Эхлэх өдөр"><Input type="date" value={at.day} onChange={(day) => set({ day })} className="font-semibold" /></LabelledInput>
        <LabelledInput label="Эхлэх цаг"><Input type="time" value={at.time} onChange={(time) => set({ time })} className="font-semibold" /></LabelledInput>
      </div>
      <div className="mt-3"><Toggle checked={value.show} onChange={(show) => onChange({ ...value, show })} label="Эхлэхээс өмнө дэлгүүрт харуулах" hint={value.show ? "Үнэ, зураг, эхлэх цаг нь харагдана. Захиалах товчгүй." : "Эхлэх хүртэл хаана ч, холбоосоор ч харагдахгүй."} /></div>
      {startAt && <p className={`tnum mt-3 mb-0 text-[16px] font-semibold ${text ? "text-secondary" : "text-danger"}`}>{text || "Энэ цаг өнгөрсөн байна."}</p>}
    </div>
  );
}

/** Гаргалтын маягтад. `taken` — захиалга орсон: эхлэлийг нь хойшлуулахгүй. */
export function StartSection({ value, onChange, taken }: { value: StartDraft; onChange: (value: StartDraft) => void; taken?: boolean }) {
  return (
    <Section title="Захиалга эхлэх">
      {taken ? <p className="m-0 text-[16px] text-ink-2">Захиалга орсон тул эхлэх цагийг нь хойшлуулахгүй.</p> : (
        <>
          <ChoiceGroup value={value.on ? "time" : "now"} onChange={(next) => onChange({ ...value, on: next === "time" })} options={[{ value: "now", label: "Шууд" }, { value: "time", label: "Цаг тавих" }]} />
          {value.on && <div className="mt-4"><StartFields value={value} onChange={onChange} /></div>}
        </>
      )}
    </Section>
  );
}
