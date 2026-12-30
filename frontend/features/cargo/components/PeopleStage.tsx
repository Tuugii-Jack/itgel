"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { LowBalance } from "@/components/admin/LowBalance";
import { ProductImage } from "@/components/ProductImage";
import { Button, buttonClass, Confirm, Empty, ErrorNote, LinkPending, Notice, Stale, Tabs } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { createReadGuard } from "@/lib/readGuard";
import { sendSmsChunks, SmsBatchError, smsSubsetToken } from "@/lib/smsBatch";
import { sameRecipients } from "@/lib/smsConfirm";
import { countSkipped, countSms, outcomeOf, smsCost, type SmsOutcome } from "@/lib/smsCount";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { ArrivalSmsPreview, ArrivalSmsSent, CargoPerson } from "@/types";
import { dayId, dayTitle, filterPeople, goodsText, PEOPLE_FILTERS, peopleByDay, smsText, storageText, unsent, waitedText, type PeopleFilter } from "../lib/cargo";
import { DaysSkeleton } from "./DayList";
import { Ahead, Check, DayRow, SelectBar } from "./parts";
import { SmsResult } from "./SmsNumbers";

/** Асууж буй хүмүүс. `told` — эдний дараа «Дахин явуулах уу?» гэж тусад нь асуух, өмнө нь SMS явсан хүмүүс. */
type Ask = { ids: string[]; preview: ArrivalSmsPreview; resend: boolean; told: string[] };
const messageOf = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof SmsBatchError ? e.message : fallback);
const toldIn = (preview: ArrivalSmsPreview) => [...new Set(preview.skipped.filter((row) => row.kind === "already_sent").map((row) => row.customerId))];

/** 4. Ирсэн бараагаа аваагүй бүх хүн, нэг хүн нэг мөр, нэг SMS. `picked` — «Ирсэн»-ээс сонгож ирсэн хүмүүс. */
export function PeopleStage({ q, refresh, picks, onPicks }: { q: string; refresh: number; picks: ReadonlySet<string>; onPicks: (next: ReadonlySet<string>) => void }) {
  const [filterRaw] = useWorkspaceQuery("filter");
  const filter = PEOPLE_FILTERS.find((one) => one.id === filterRaw)?.id ?? "";
  const [people, setPeople] = useState<CargoPerson[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toggled, setToggled] = useState<Readonly<Record<string, boolean>>>({});
  const requests = useRef(0);
  const load = useCallback(async () => {
    const request = ++requests.current;
    setLoading(true);
    setError(null);
    try {
      const rows = await adminApi.cargoPeople();
      if (request === requests.current) setPeople(rows);
    } catch (e) {
      if (request === requests.current) setError(messageOf(e, "Ачаалж чадсангүй."));
    } finally {
      if (request === requests.current) setLoading(false);
    }
  }, []);
  useEffect(() => {
    const current = requests, timer = setTimeout(load, 0);
    return () => { clearTimeout(timer); current.current++; };
  }, [load, refresh]);

  const shown = filterPeople(people ?? [], filter, q), days = peopleByDay(shown), here = new Set((people ?? []).map((person) => person.id));
  /** Бараагаа авсан хүн сонголтоос өөрөө гарна. */
  const chosen = [...picks].filter((id) => here.has(id));
  const pick = (ids: readonly string[], on: boolean) => { const next = new Set(chosen); for (const id of ids) if (on) next.add(id); else next.delete(id); onPicks(next); };
  const [entered] = useState(picks);
  const scope = `${filter}/${q.trim()}`;
  /** Хайхад таарсан, «Ирсэн»-ээс сонгож ирсэн хүнтэй өдөр өөрөө нээлттэй. */
  const isOpen = (day: { day: string | null; people: CargoPerson[] }) => toggled[`${scope}/${dayId(day.day)}`] ?? (q.trim() !== "" || day.people.some((person) => entered.has(person.id)));

  const [ask, setAsk] = useState<Ask | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const [nobody, setNobody] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [outcome, setOutcome] = useState<{ value: SmsOutcome; priceEach: number | null | undefined } | null>(null);
  // Асуулт солигдсоны дараа давхар даралтын хоёр дахь нь уншаагүй асуултыг батлахгүй.
  const [guard] = useState(() => createReadGuard(1_000));

  const again = async (told: string[]) => {
    const preview = await adminApi.previewCargoSms({ customerIds: told, resend: true });
    guard.arm();
    setAsk(preview.recipients.length > 0 ? { ids: told, preview, resend: true, told: [] } : null);
    if (preview.recipients.length === 0) setNobody(countSkipped(preview.skipped).reasons.map((row) => `${row.people} хүн ${row.label}`).join(", ") || "сонгосон хүн алга");
  };
  const open = async (ids: string[]) => {
    setSendError(null);
    setOutcome(null);
    setNobody(null);
    setAsk(null);
    try {
      const preview = await adminApi.previewCargoSms({ customerIds: ids }), told = toldIn(preview);
      guard.arm();
      if (preview.recipients.length > 0) setAsk({ ids, preview, resend: false, told });
      else if (told.length > 0) await again(told);
      else setNobody(countSkipped(preview.skipped).reasons.map((row) => `${row.people} хүн ${row.label}`).join(", ") || "сонгосон хүн алга");
    } catch (e) {
      setSendError(messageOf(e, "SMS-ийн жагсаалт ачаалж чадсангүй."));
    }
  };
  const send = async () => {
    if (!ask || !guard.ready()) return;
    setSendError(null);
    const replies: ArrivalSmsSent[] = [], total = ask.preview.recipients.length, resend = ask.resend || undefined;
    /** Яг одоо хариугаа хүлээж буй хэсгийн хүн. */
    let waiting = 0;
    try {
      const live = await adminApi.previewCargoSms({ customerIds: ask.ids, resend });
      if (!sameRecipients(ask.preview.recipients, live.recipients)) {
        guard.arm();
        if (live.recipients.length === 0) setAsk(null);
        else setAsk({ ...ask, preview: live, told: ask.resend ? [] : toldIn(live) });
        return setSendError(live.recipients.length === 0 ? "Энэ хүмүүст SMS явсан, эсвэл бараагаа авсан байна. Илгээгээгүй." : "Жагсаалт өөрчлөгдсөн байна. Илгээгээгүй. Доорх хүмүүс, бичвэрийг шалгаад дахин батална уу.");
      }
      const sendKey = crypto.randomUUID();
      await sendSmsChunks(live.recipients, async (chunk) => {
        waiting = chunk.length;
        const reply = await adminApi.sendCargoSms({
          customerIds: chunk.map((row) => row.customerId), orderIds: chunk.map((row) => row.orderId), resend, sendKey,
          previewToken: await smsSubsetToken(chunk.map((row) => ({ id: row.orderId, text: row.text })), "shop", ask.resend ? "order-resend" : "order"),
        });
        waiting = 0;
        replies.push(reply);
        return reply;
      }, (completed, all) => setProgress({ completed, total: all }), (reply) => Boolean(reply.stopped));
      const failed = replies.flatMap((row) => row.failed), stopped = replies.find((row) => row.stopped)?.stopped;
      if (stopped) setSendError(stopped);
      else if (failed.length > 0) setSendError(failed.slice(0, 5).map((row) => `${customerNameLabel(row.name)}, ${phoneLabel(row.phone)}: ${row.error}`).join(" "));
      setOutcome({ value: outcomeOf(replies, total), priceEach: live.priceEach });
      // Дараагийн асуулт бэлэн болтол энэ нь түгжээтэй хэвээр: хооронд нь алга болбол сүүлийн даралт доорх жагсаалтын товчинд онож, сая явсан хүмүүсийг дахин асууна.
      if (!stopped && ask.told.length > 0) await again(ask.told);
      else { setAsk(null); onPicks(new Set()); }
      await load();
    } catch (e) {
      setSendError(messageOf(e, "SMS илгээж чадсангүй."));
      const reason = e instanceof SmsBatchError ? e.originalError : e;
      // Сервер татгалзсан (4xx) бол тэр хэсэг яваагүй. Хариу нь ирээгүй бол явсан байж болно.
      const lost = reason instanceof ApiError && reason.status >= 400 && reason.status < 500 ? 0 : waiting;
      if (replies.length > 0 || lost > 0) { setOutcome({ value: outcomeOf(replies, total, lost), priceEach: ask.preview.priceEach }); setAsk(null); await load(); }
    } finally {
      setProgress(null);
    }
  };

  const locked = people === null || (loading && people === null), ids = shown.map((person) => person.id);
  const count = ask && countSms(ask.preview.recipients, ask.preview.template), cost = count && smsCost(count.sms, ask.preview.priceEach), skipped = ask && !ask.resend ? countSkipped(ask.preview.skipped.filter((row) => row.kind !== "already_sent")) : null;
  return (
    <>
      <SelectBar every={ids.length > 0 && ids.every((id) => picks.has(id))} some={chosen.length > 0} locked={locked || ids.length === 0} onAll={(on) => pick(ids, on)} onClear={() => onPicks(new Set())} q={q} placeholder="Нэр, утас, бараа" summary={`${chosen.length} хүн`}>
        <Button size="bar" disabled={chosen.length === 0 || ask !== null} busyText="Шалгаж байна…" onClick={() => open(chosen)} className="max-lg:w-full">{chosen.length > 0 ? `SMS явуулах, ${chosen.length} хүн` : "SMS явуулах"}</Button>
      </SelectBar>
      <Tabs chips className="mb-3 max-md:-mx-4 max-md:px-4" label="Хүмүүсийн шүүлт" value={filter} onChange={(next: PeopleFilter) => updateWorkspaceQuery({ filter: next || null })} items={PEOPLE_FILTERS.map(({ id, label }) => ({ id, label, count: people ? filterPeople(people, id, q).length : undefined }))} />

      {(ask || outcome || sendError || nobody) && (
        <Ahead key={`${ask ? (ask.resend ? "again" : "ask") : "done"}`} className="mb-3.5 flex flex-col gap-3">
          {ask?.preview.lowBalance && <LowBalance />}
          {outcome && <SmsResult outcome={outcome.value} priceEach={outcome.priceEach} />}
          {sendError && <ErrorNote>{sendError}</ErrorNote>}
          {nobody && <div role="status"><Notice tone="warn" title="SMS илгээх хүн алга">{nobody}.</Notice></div>}
          {progress && <div role="status" className="tnum text-[15px] font-semibold">SMS илгээж байна: {progress.completed} / {progress.total}</div>}
          {ask && count && (
            <Confirm key={String(ask.resend)} question={ask.resend ? `Өмнө нь SMS явсан ${count.people} хүнд дахин явуулах уу?` : `${count.people} хүнд ${count.sms} SMS явуулах уу?`} yes={ask.resend ? "Тийм, дахин явуулах" : "Тийм, явуулах"} busyText="Илгээж байна…" onNo={() => setAsk(null)} onYes={send}>
              <span className="tnum block">{cost !== null ? `${count.sms} SMS, ойролцоогоор ${money(cost)}. ` : `${count.sms} SMS. Үнэ нь мэдэгдэхгүй. `}Дэлгүүрийн дугаараас{ask.preview.sender ? ` (${ask.preview.sender})` : ""} явна.</span>
              {skipped && skipped.people > 0 && <span className="tnum block">Алгасах {skipped.people} хүн: {skipped.reasons.map((row) => `${row.label} ${row.people}`).join(", ")}.</span>}
              {ask.told.length > 0 && <span className="tnum block">Өмнө нь SMS явсан {ask.told.length} хүнийг дараа нь тусад нь асууна.</span>}
              <ul className="tnum mt-3 mb-0 max-h-52 list-none divide-y divide-line overflow-y-auto rounded-[10px] border border-line bg-bg p-0">{ask.preview.recipients.map((row) => <li key={row.orderId} className="px-3 py-2 wrap-anywhere"><strong className="text-ink">{customerNameLabel(row.name)}, {phoneLabel(row.phone)}</strong><span className="block">{row.text}</span></li>)}</ul>
            </Confirm>
          )}
        </Ahead>
      )}

      {error && <div className="mb-3"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      {people === null ? !error && <DaysSkeleton /> : (
        <Stale busy={loading}>
          {days.length === 0 ? <Empty>{people.length === 0 ? "Ирсэн бараагаа аваагүй хүн алга." : <>Таарах хүн алга.<Button size="sm" variant="outline" onClick={() => updateWorkspaceQuery({ q: null, filter: null })}>Хайлт, шүүлтийг цэвэрлэх</Button></>}</Empty> : (
            <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
              {days.map((day) => {
                const own = day.people.map((person) => person.id), fresh = day.people.filter(unsent).map((person) => person.id), open_ = isOpen(day);
                return (
                  <DayRow key={dayId(day.day)} title={dayTitle("sms", day.day)} sub={`${day.people.length} хүн`} open={open_} onToggle={() => setToggled((now) => ({ ...now, [`${scope}/${dayId(day.day)}`]: !open_ }))} picked={own.filter((id) => picks.has(id)).length} total={own.length} locked={locked} onPick={(on) => pick(own, on)}
                    action={fresh.length > 0 ? <Button size="sm" variant="outline" aria-label={`${dayTitle("sms", day.day)}: ${fresh.length} хүнд SMS явуулах`} disabled={ask !== null || loading} busyText="" onClick={() => open(fresh)}>{`${fresh.length} хүнд SMS явуулах`}</Button> : <span className="px-1 text-[15px] text-ink-2">Бүгдэд SMS явсан</span>}>
                    <ul className="m-0 list-none p-0">{day.people.map((person) => <PersonRow key={person.id} person={person} picked={picks.has(person.id)} onPick={(on) => pick([person.id], on)} />)}</ul>
                  </DayRow>
                );
              })}
            </ul>
          )}
        </Stale>
      )}
    </>
  );
}

const SMS_TONE: Record<CargoPerson["sms"], string> = { none: "font-semibold text-warn", new: "font-semibold text-warn", sent: "text-ok", waiting: "text-ink-2", no_phone: "text-ink-2" };
function PersonRow({ person, picked, onPick }: { person: CargoPerson; picked: boolean; onPick: (on: boolean) => void }) {
  const name = customerNameLabel(person.name), many = person.names.length > 1;
  const cell = (label: string, value: string, tone = "") => <div className="tnum min-w-0 text-[15px] leading-[1.35]"><dt className="text-[14px] text-ink-2">{label}</dt><dd className={`m-0 wrap-anywhere ${tone}`}>{value}</dd></div>;
  return (
    <li className="grid grid-cols-[44px_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 border-t border-line p-2 md:grid-cols-[44px_minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,2.3fr)_auto] md:gap-x-3 md:pr-3">
      <Check label={`${name} сонгох`} checked={picked} onChange={onPick} />
      <div className="min-w-0"><h3 className="m-0 text-[16px] leading-[1.3] font-bold wrap-anywhere">{name}</h3>{person.phone ? <a href={`tel:${person.phone}`} className="tnum relative text-[15px] text-ink-2 no-underline before:absolute before:-inset-x-1 before:top-1/2 before:h-11 before:-translate-y-1/2">{phoneLabel(person.phone)}</a> : <span className="text-[15px] text-ink-2">Утасгүй</span>}</div>
      <Link href={`/workspace/shop/handover?person=${encodeURIComponent(person.id)}&from=cargo`} prefetch={false} aria-label={`${name}: олгох`} className={`${buttonClass({ variant: "outline", size: "sm" })} md:order-last`}>Олгох<LinkPending /></Link>
      <div className="tnum col-span-2 col-start-2 flex min-w-0 items-center gap-2 text-[15px] md:max-lg:flex-col md:max-lg:items-start md:col-span-1 md:col-start-auto" title={person.names.join(", ")}>
        {many && <span aria-hidden className="flex shrink-0 gap-1">{person.images.map((image) => <ProductImage key={image} src={image} alt="" sizes="36px" className="size-9 rounded-[7px]" />)}</span>}
        <span className={many ? "whitespace-nowrap" : "min-w-0 wrap-anywhere"}>{goodsText(person)}{many && <span className="sr-only">: {person.names.join(", ")}</span>}</span>
      </div>
      <dl className="col-span-2 col-start-2 m-0 grid grid-cols-[0.8fr_1fr_1.1fr] gap-x-2 md:col-span-1 md:col-start-auto">
        {cell("Хүлээсэн", waitedText(person.since))}
        {cell("SMS", smsText(person), SMS_TONE[person.sms])}
        {cell("Агуулах", storageText(person, money), person.storageDue > 0 ? "font-bold text-danger" : "")}
      </dl>
    </li>
  );
}
