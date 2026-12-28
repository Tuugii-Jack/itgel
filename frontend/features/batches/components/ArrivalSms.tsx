"use client";

import { useEffect, useState } from "react";
import { LowBalance } from "@/components/admin/LowBalance";
import { Panel } from "@/components/admin/shared";
import { Button, Confirm, ErrorNote, Field, Skeleton, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { createReadGuard } from "@/lib/readGuard";
import { sendSmsChunks, SmsBatchError, smsSubsetToken } from "@/lib/smsBatch";
import { sameRecipients } from "@/lib/smsConfirm";
import { countSms, outcomeOf, smsCost, type SmsOutcome } from "@/lib/smsCount";
import { smsStatusLabel } from "@/lib/smsStatus";
import { SmsPlan, SmsResult } from "./SmsNumbers";
import type { AdminBatchDetail, ArrivalSmsOrder, ArrivalSmsPreview, ArrivalSmsPreviewRecipient } from "@/types";

/** «Модон ор», олон захиалгатай бол «3 захиалга: Модон ор, Ширээ». */
const goodsOf = (orders: ArrivalSmsOrder[]): string => {
  const goods = [...new Set(orders.map((order) => order.goods))];
  return `${orders.length > 1 ? `${orders.length} захиалга: ` : ""}${goods.slice(0, 3).join(", ")}${goods.length > 3 ? "…" : ""}`;
};
const whoOf = (row: { name: string | null; phone: string | null }): string => [customerNameLabel(row.name), row.phone && phoneLabel(row.phone)].filter(Boolean).join(", ");
/** Хэнд илгээх гэж байгаа. `orderId` байхгүй бол бүгдэд, `resend` — өмнө явсан хүнд дахин. */
type Ask = { orderId?: string; who?: string; resend?: boolean };
const SHOWN = 20;

/**
 * «Бараа ирлээ» SMS: хэдэн захиалгатай ч нэг хүнд нэг. Асуултад харуулсан хүмүүст, харуулсан бичвэр л явна: илгээхийн өмнө серверээс дахин асууж, зөрвөл
 * илгээхгүйгээр шинэ жагсаалтыг харуулна.
 */
export function ArrivalSms({ batch, onSent }: { batch: AdminBatchDetail; onSent: () => Promise<unknown> }) {
  const [preview, setPreview] = useState<ArrivalSmsPreview | null>(null);
  const [text, setText] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Сүүлийн илгээлтийн дүн. Дараагийн асуулт хүртэл харагдана. */
  const [outcome, setOutcome] = useState<SmsOutcome | null>(null);
  const [all, setAll] = useState(false);
  // Жагсаалт солигдсоны дараа давхар даралтын хоёр дахь нь хараагүй хүмүүст илгээхгүй.
  const [guard] = useState(() => createReadGuard(1_000));
  const message = (e: unknown, fallback: string) => (e instanceof ApiError || e instanceof SmsBatchError ? e.message : fallback);

  const refresh = async (commonText = text.trim()) => {
    const data = await adminApi.previewBatchArrivalSms(batch.id, commonText ? { commonText } : undefined);
    setPreview(data);
    return data;
  };
  useEffect(() => {
    let active = true;
    adminApi.previewBatchArrivalSms(batch.id).then((data) => { if (active) { setPreview(data); setError(null); } }, (e) => { if (active) setError(e instanceof ApiError ? e.message : "SMS-ийн жагсаалт ачаалж чадсангүй."); });
    return () => { active = false; };
  }, [batch.id, batch.stage]);

  const recipients = preview?.recipients ?? [];
  const pick = (rows: ArrivalSmsPreviewRecipient[], target: Ask) => (target.orderId ? rows.filter((row) => row.orderId === target.orderId) : rows);
  const chosen = ask ? pick(recipients, ask) : [];
  const count = ask?.resend ? 1 : chosen.length;
  /** Асуултад байгаа SMS-ийн тоо: урт бичвэр нэг хүнд хоёр SMS болно. */
  const units = ask?.resend && chosen.length === 0 ? 1 : countSms(chosen, preview?.template).sms;
  const cost = smsCost(units, preview?.priceEach);

  const send = async () => {
    if (!ask || !guard.ready()) return;
    setError(null);
    setOutcome(null);
    const replies: Awaited<ReturnType<typeof adminApi.sendBatchArrivalSms>>[] = [];
    /** Яг одоо хариугаа хүлээж буй хэсгийн хүн. */
    let waiting = 0;
    const deliver = async (size: number, body: Parameters<typeof adminApi.sendBatchArrivalSms>[1]) => {
      waiting = size;
      const reply = await adminApi.sendBatchArrivalSms(batch.id, body);
      waiting = 0;
      replies.push(reply);
      return reply;
    };
    try {
      const live = await refresh();
      const target = pick(live.recipients, ask);
      if (!ask.resend && !sameRecipients(chosen, target)) {
        guard.arm();
        return setError(target.length === 0 ? "Энэ хүмүүст SMS явсан, эсвэл илгээх хүн алга болсон байна." : "Жагсаалт өөрчлөгдсөн байна. Илгээгээгүй. Доорх хүмүүс, бичвэрийг шалгаад дахин батална уу.");
      }
      if (!live.previewToken) return setError("Серверээс баталгаа ирсэнгүй. Дахин оролдоно уу.");
      const commonText = text.trim() || undefined, sendKey = crypto.randomUUID();
      if (ask.orderId) await deliver(1, { orderId: ask.orderId, resend: ask.resend || undefined, previewToken: live.previewToken, commonText, sendKey });
      else await sendSmsChunks(target, async (chunk) => deliver(chunk.length, { orderIds: chunk.map((row) => row.orderId), previewToken: await smsSubsetToken(chunk.map((row) => ({ id: row.orderId, text: row.text })), "shop", "order"), commonText, sendKey }), (completed, total) => setProgress({ completed, total }), (row) => Boolean(row.stopped));
      const failed = replies.flatMap((row) => row.failed), stopped = replies.find((row) => row.stopped)?.stopped;
      if (stopped) setError(stopped);
      else if (failed.length > 0) setError(failed.slice(0, 5).map((row) => `${whoOf(row)}: ${row.error}`).join(" "));
      setOutcome(outcomeOf(replies, count));
      setAsk(null);
      await onSent();
      // Явсан хүмүүсийг жагсаалтаас хасна: зогссон илгээлтийн үлдсэн тоо зөв харагдана.
      await refresh().catch(() => undefined);
    } catch (e) {
      setError(message(e, "SMS илгээж чадсангүй."));
      const reason = e instanceof SmsBatchError ? e.originalError : e;
      // Сервер татгалзсан (4xx) бол тэр хэсэг яваагүй. Хариу нь ирээгүй бол явсан байж болно.
      const lost = reason instanceof ApiError && reason.status >= 400 && reason.status < 500 ? 0 : waiting;
      if (replies.length > 0 || lost > 0) setOutcome(outcomeOf(replies, count, lost));
    } finally {
      setProgress(null);
    }
  };
  const open = (next: Ask) => {
    setError(null);
    setOutcome(null);
    setAsk(next);
  };

  const rows = all ? recipients : recipients.slice(0, SHOWN);
  const skipped = preview?.skipped ?? [];
  const line = "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line px-4 py-2.5 lg:px-6";
  return (
    <Panel title="Бараа ирсэн SMS" aside={recipients.length > 0 && !ask && <Button size="sm" onClick={() => open({})}>{`Бүгдэд илгээх, ${countSms(recipients, preview?.template).sms} SMS`}</Button>} className="overflow-clip">
      {preview && !ask && (recipients.length > 0 || skipped.length > 0) && <div className="border-b border-line"><SmsPlan preview={preview} /></div>}
      {(outcome || error || ask || progress) && (
        <div className="flex flex-col gap-3 p-4 lg:px-6">
          {ask && preview?.lowBalance && <LowBalance />}
          {outcome && <SmsResult outcome={outcome} priceEach={preview?.priceEach} />}
          {error && <ErrorNote>{error}</ErrorNote>}
          {progress && <div role="status" className="tnum text-[15px] font-semibold">SMS илгээж байна: {progress.completed} / {progress.total}</div>}
          {ask && (count > 0 || ask.resend) && (
            <Confirm question={ask.orderId ? `${ask.who}: ${ask.resend ? "SMS дахин илгээх үү?" : "SMS илгээх үү?"}` : `${countSms(chosen, preview?.template).people} хүнд ${units} SMS илгээх үү?`} yes="Тийм, илгээх" busyText="Илгээж байна…" onNo={() => setAsk(null)} onYes={send}>
              <span className="tnum">{cost !== null ? `${units} SMS, ойролцоогоор ${money(cost)}. ` : `${units} SMS. Үнэ нь мэдэгдэхгүй. `}Дэлгүүрийн дугаараас{preview?.sender ? ` (${preview.sender})` : ""} явна.{preview?.template ? " Бичвэр нь бэлэн загвар." : ""}</span>
              {!preview?.template && <div className="mt-3 flex flex-col items-start gap-2">
                <div className="w-full"><Field label="Бичвэр" hint="{utas} хүний дугаараар солигдоно. Хоосон бол үндсэн загвар."><Textarea value={text} onChange={setText} rows={2} resize="y" placeholder="itgel {utas} бараа ирлээ." /></Field></div>
                <Button size="sm" variant="outline" busyText="Шинэчилж байна…" onClick={async () => { setError(null); try { await refresh(); } catch (e) { setError(message(e, "Урьдчилан харуулж чадсангүй.")); } }}>Урьдчилан харах</Button>
              </div>}
              <ul className="tnum mt-3 mb-0 max-h-52 list-none divide-y divide-line overflow-y-auto rounded-[10px] border border-line bg-bg p-0">{chosen.map((row) => <li key={row.orderId} className="px-3 py-2 wrap-anywhere"><strong className="text-ink">{whoOf(row)}</strong><span className="block">{goodsOf(row.orders)}</span><span className="block">{row.text}</span><span className="block text-[14px]">{row.chars ?? [...row.text].length} тэмдэгт{row.segments != null ? `, ${row.segments} SMS` : ""}</span></li>)}</ul>
            </Confirm>
          )}
        </div>
      )}
      {preview === null ? !error && <div className="p-4"><Skeleton className="h-24" /></div> : recipients.length === 0 && skipped.length === 0 ? <p className="m-0 px-4 py-5 text-[16px] text-ink-2 lg:px-6">SMS илгээх хүн алга.</p> : (
        <ul className="m-0 list-none p-0 [&>li:first-child]:border-t-0">
          {rows.map((row) => <li key={row.orderId} className={line}><span className="tnum min-w-0 flex-1 basis-48 text-[15px] wrap-anywhere"><strong className="text-[16px]">{customerNameLabel(row.name)}</strong> <span className="text-ink-2">{phoneLabel(row.phone)}</span><span className="block text-ink-2">{goodsOf(row.orders)}</span></span><Button size="sm" variant="outline" disabled={ask !== null} aria-label={`${whoOf(row)}: SMS илгээх`} onClick={() => open({ orderId: row.orderId, who: whoOf(row) })}>SMS илгээх</Button></li>)}
          {recipients.length > SHOWN && !all && <li className={line}><Button size="sm" variant="ghost" onClick={() => setAll(true)}>{`Бүгдийг харах, ${recipients.length} хүн`}</Button></li>}
          {skipped.map((row) => <li key={row.orderId} className={line}><span className="tnum min-w-0 flex-1 basis-48 text-[15px] wrap-anywhere"><strong className="text-[16px]">{customerNameLabel(row.name)}</strong> <span className="text-ink-2">{[row.phone && phoneLabel(row.phone), row.reason, row.status && smsStatusLabel(row.status, row.error)].filter(Boolean).join(". ")}</span><span className="block text-ink-2">{goodsOf(row.orders)}</span></span>{row.kind === "already_sent" && <Button size="sm" variant="outline" disabled={ask !== null} aria-label={`${whoOf(row)}: дахин илгээх`} onClick={() => open({ orderId: row.orderId, who: whoOf(row), resend: true })}>Дахин илгээх</Button>}</li>)}
        </ul>
      )}
    </Panel>
  );
}
