"use client";

import { useEffect, useState } from "react";
import { Panel } from "@/components/admin/shared";
import { Button, Confirm, ErrorNote, Field, Notice, Skeleton, Textarea } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { createReadGuard } from "@/lib/readGuard";
import { sendSmsChunks, SmsBatchError, smsSubsetToken } from "@/lib/smsBatch";
import { sameRecipients } from "@/lib/smsConfirm";
import { smsStatusLabel, smsToastForSend } from "@/lib/smsStatus";
import type { AdminBatchDetail, ArrivalSmsPreview, ArrivalSmsPreviewRecipient } from "@/types";

/** Хэнд илгээх гэж байгаа. `orderId` байхгүй бол бүгдэд, `resend` — өмнө явсан хүнд дахин. */
type Ask = { orderId?: string; code?: string; resend?: boolean };
const SHOWN = 20;

/**
 * «Бараа ирлээ» SMS. Асуултад харуулсан хүмүүст, харуулсан бичвэр л явна: илгээхийн өмнө серверээс дахин асууж, зөрвөл
 * илгээхгүйгээр шинэ жагсаалтыг харуулна.
 */
export function ArrivalSms({ batch, onSent }: { batch: AdminBatchDetail; onSent: () => Promise<unknown> }) {
  const [preview, setPreview] = useState<ArrivalSmsPreview | null>(null);
  const [text, setText] = useState("");
  const [ask, setAsk] = useState<Ask | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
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

  const send = async () => {
    if (!ask || !guard.ready()) return;
    setError(null);
    setNotice(null);
    try {
      const live = await refresh();
      const target = pick(live.recipients, ask);
      if (!ask.resend && !sameRecipients(chosen, target)) {
        guard.arm();
        return setError(target.length === 0 ? "Энэ хүмүүст SMS явсан, эсвэл илгээх хүн алга болсон байна." : "Жагсаалт өөрчлөгдсөн байна. Илгээгээгүй. Доорх хүмүүс, бичвэрийг шалгаад дахин батална уу.");
      }
      if (!live.previewToken) return setError("Серверээс баталгаа ирсэнгүй. Дахин оролдоно уу.");
      const common = text.trim() || undefined, sendKey = crypto.randomUUID();
      const results = ask.orderId
        ? [await adminApi.sendBatchArrivalSms(batch.id, { orderId: ask.orderId, resend: ask.resend || undefined, previewToken: live.previewToken, commonText: common, sendKey })]
        : await sendSmsChunks(target, async (chunk) => adminApi.sendBatchArrivalSms(batch.id, { orderIds: chunk.map((row) => row.orderId), previewToken: await smsSubsetToken(chunk.map((row) => ({ id: row.orderId, text: row.text })), "shop", "order"), commonText: common, sendKey }), (completed, total) => setProgress({ completed, total }), (row) => Boolean(row.stopped));
      const add = (key: "sent" | "skipped" | "pending" | "delivered" | "unknown") => results.reduce((total, row) => total + (row[key] ?? 0), 0);
      const failed = results.flatMap((row) => row.failed), sent = add("sent"), stopped = results.find((row) => row.stopped)?.stopped;
      if (stopped) setError(`${stopped} Илгээсэн: ${sent}. Үлдсэн: ${count - sent - add("skipped") - failed.length}.`);
      else if (failed.length > 0) setError(failed.slice(0, 5).map((row) => `${row.code}: ${row.error}`).join(" "));
      if (sent > 0 && !stopped) setNotice(`${sent} хүнд илгээсэн. ${smsToastForSend({ sent, pending: add("pending"), delivered: add("delivered"), unknown: add("unknown"), failed: failed.length })?.message ?? ""}`);
      setAsk(null);
      await onSent();
      // Явсан хүмүүсийг жагсаалтаас хасна: зогссон илгээлтийн үлдсэн тоо зөв харагдана.
      await refresh().catch(() => undefined);
    } catch (e) {
      setError(message(e, "SMS илгээж чадсангүй."));
    } finally {
      setProgress(null);
    }
  };
  const open = (next: Ask) => {
    setError(null);
    setNotice(null);
    setAsk(next);
  };

  const rows = all ? recipients : recipients.slice(0, SHOWN);
  const skipped = preview?.skipped ?? [];
  const line = "flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-line px-4 py-2.5 lg:px-6";
  return (
    <Panel title="Бараа ирсэн SMS" aside={recipients.length > 0 && !ask && <Button size="sm" onClick={() => open({})}>{`Бүгдэд илгээх, ${recipients.length} хүн`}</Button>} className="overflow-clip">
      {(notice || error || ask || progress) && (
        <div className="flex flex-col gap-3 p-4 lg:px-6">
          {notice && <div role="status"><Notice tone="ok">{notice}</Notice></div>}
          {error && <ErrorNote>{error}</ErrorNote>}
          {progress && <div role="status" className="tnum text-[15px] font-semibold">SMS илгээж байна: {progress.completed} / {progress.total}</div>}
          {ask && (count > 0 || ask.resend) && (
            <Confirm question={ask.orderId ? `${chosen[0]?.code ?? ask.code} ${ask.resend ? "захиалгад SMS дахин илгээх үү?" : "захиалгад SMS илгээх үү?"}` : `${count} хүнд SMS илгээх үү?`} yes="Тийм, илгээх" busyText="Илгээж байна…" onNo={() => setAsk(null)} onYes={send}>
              <span className="tnum">{preview?.priceEach ? `${count} SMS, ойролцоогоор ${money(preview.priceEach * count)}. ` : ""}Дэлгүүрийн дугаараас{preview?.sender ? ` (${preview.sender})` : ""} явна.{preview?.template ? " Бичвэр нь бэлэн загвар." : ""}</span>
              {!preview?.template && <div className="mt-3 flex flex-col items-start gap-2">
                <div className="w-full"><Field label="Бичвэр" hint="{code} захиалгын кодоор солигдоно. Хоосон бол үндсэн загвар."><Textarea value={text} onChange={setText} rows={2} resize="y" placeholder="itgel {code} бараа ирлээ." /></Field></div>
                <Button size="sm" variant="outline" busyText="Шинэчилж байна…" onClick={async () => { setError(null); try { await refresh(); } catch (e) { setError(message(e, "Урьдчилан харуулж чадсангүй.")); } }}>Урьдчилан харах</Button>
              </div>}
              <ul className="tnum mt-3 mb-0 max-h-52 list-none divide-y divide-line overflow-y-auto rounded-[10px] border border-line bg-bg p-0">{chosen.map((row) => <li key={row.orderId} className="px-3 py-2 wrap-anywhere"><strong className="text-ink">{row.code}, {customerNameLabel(row.name)}, {phoneLabel(row.phone)}</strong><span className="block">{row.text}</span><span className="block text-[14px]">{row.chars ?? [...row.text].length} тэмдэгт{row.segments != null ? `, ${row.segments} SMS` : ""}</span></li>)}</ul>
            </Confirm>
          )}
        </div>
      )}
      {preview === null ? !error && <div className="p-4"><Skeleton className="h-24" /></div> : recipients.length === 0 && skipped.length === 0 ? <p className="m-0 px-4 py-5 text-[16px] text-ink-2 lg:px-6">SMS илгээх захиалга алга.</p> : (
        <ul className="m-0 list-none p-0 [&>li:first-child]:border-t-0">
          {rows.map((row) => <li key={row.orderId} className={line}><span className="tnum min-w-0 flex-1 basis-48 text-[15px] wrap-anywhere"><strong className="text-[16px]">{customerNameLabel(row.name)}</strong> <span className="text-ink-2">{phoneLabel(row.phone)}, {row.code}</span></span><Button size="sm" variant="outline" disabled={ask !== null} onClick={() => open({ orderId: row.orderId, code: row.code })}>SMS илгээх</Button></li>)}
          {recipients.length > SHOWN && !all && <li className={line}><Button size="sm" variant="ghost" onClick={() => setAll(true)}>{`Бүгдийг харах, ${recipients.length} хүн`}</Button></li>}
          {skipped.map((row) => <li key={row.orderId} className={line}><span className="tnum min-w-0 flex-1 basis-48 text-[15px] wrap-anywhere"><strong className="text-[16px]">{row.code}</strong> <span className="text-ink-2">{[row.reason, row.status && smsStatusLabel(row.status, row.error)].filter(Boolean).join(". ")}</span></span>{row.reason === "Аль хэдийн илгээсэн" && <Button size="sm" variant="outline" disabled={ask !== null} onClick={() => open({ orderId: row.orderId, code: row.code, resend: true })}>Дахин илгээх</Button>}</li>)}
        </ul>
      )}
    </Panel>
  );
}
