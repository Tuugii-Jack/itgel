import { useState } from "react";
import { ApiError, leasingApi } from "@/lib/api";
import { createReadGuard } from "@/lib/readGuard";
import { sendSmsChunks, SmsBatchError, smsSubsetToken } from "@/lib/smsBatch";

type Preview = Awaited<ReturnType<typeof leasingApi.previewSms>>;
type Failed = { phone: string; error: string };
/** Бүх хүнд хариутай дуусаагүй илгээлт. */
type Unfinished = { typed: string; text: string; sendKey: string };
export type SmsResult = { sent: number; pending: number; delivered: number; unknown: number; failed: Failed[] };

const STORE = "itgel.leasing-sms-unfinished";
const readUnfinished = (): Unfinished | null => {
  try {
    const found = JSON.parse(sessionStorage.getItem(STORE) ?? "null") as Partial<Unfinished> | null;
    return found && typeof found.typed === "string" && typeof found.text === "string" && typeof found.sendKey === "string" ? { typed: found.typed, text: found.text, sendKey: found.sendKey } : null;
  } catch {
    return null;
  }
};
const keepUnfinished = (value: Unfinished | null) => {
  try {
    if (value) sessionStorage.setItem(STORE, JSON.stringify(value)); else sessionStorage.removeItem(STORE);
  } catch {
    // Хувийн горимд хадгалагдахгүй: энэ хуудас нээлттэй байх хооронд хамгаалалт хэвээр.
  }
};
const reason = (error: unknown, fallback: string) => (error instanceof ApiError || error instanceof SmsBatchError ? error.message : fallback);

/**
 * Чөлөөт SMS: серверийн баталсан бичвэр, дугаарыг асуултад харуулж, яг тэднийг л илгээнэ. Хариу нь тасарсан, зарим нь яваагүй
 * бол ижил бичвэр ижил түлхүүртэй дахин явна: сервер аль хэдийн авсан хүнд давхар илгээхгүй. Хуудас дахин ачаалсан ч хэвээр.
 */
export function useSmsSend() {
  const [draft, setDraft] = useState<(Preview & { typed: string; sendKey: string }) | null>(null);
  const [unfinished, setUnfinished] = useState(readUnfinished);
  const remember = (value: Unfinished | null) => { setUnfinished(value); keepUnfinished(value); };
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // «Шалгах»-ын оронд «Тийм, илгээх» гарч ирэхэд давхар даралт уншаагүй зүйлийг илгээхгүй.
  const [guard] = useState(() => createReadGuard(700));

  const review = async (phones: string[], text: string) => {
    setError(null);
    try {
      const data = await leasingApi.previewSms(phones, text.trim());
      if (data.invalid.length > 0 || data.phones.length !== phones.length) return setError(`Сервер ${data.invalid.join(", ") || "зарим"} дугаарыг хүлээж авсангүй. Дугаараа шалгана уу.`);
      setDraft({ ...data, typed: text.trim(), sendKey: unfinished?.text === data.text ? unfinished.sendKey : crypto.randomUUID() });
      guard.arm();
    } catch (e) {
      setError(reason(e, "Урьдчилан харж чадсангүй."));
    }
  };
  /** Дууссан бол үр дүн, хариу нь тасарсан, зогссон бол null: асуулт нээлттэй үлдэнэ. */
  const send = async (): Promise<SmsResult | null> => {
    if (!draft || !guard.ready()) return null;
    const attempt = { typed: draft.typed, text: draft.text, sendKey: draft.sendKey };
    setError(null);
    remember(attempt);
    try {
      const rows = await sendSmsChunks(draft.phones, async (chunk) => leasingApi.sendSms(chunk, draft.text, await smsSubsetToken(chunk.map((phone) => ({ id: phone, text: draft.text })), "leasing"), draft.sendKey), (completed, total) => setProgress({ completed, total }));
      const add = (key: "sent" | "pending" | "delivered" | "unknown") => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
      const result = { sent: add("sent"), pending: add("pending"), delivered: add("delivered"), unknown: add("unknown"), failed: rows.flatMap((row) => row.failed) };
      setDraft(null);
      if (result.failed.length === 0) remember(null);
      return result;
    } catch (e) {
      setError(`${reason(e, "Илгээж чадсангүй.")} Дахин илгээхэд аль хэдийн авсан хүнд давхар очихгүй.`);
      return null;
    } finally {
      setProgress(null);
    }
  };
  return { draft, unfinished, progress, error, review, send, setError, close: () => { setDraft(null); setError(null); }, forget: () => remember(null) };
}
