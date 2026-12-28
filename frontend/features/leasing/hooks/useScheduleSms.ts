import { customerNameLabel } from "@/lib/format";
import { useCallback, useEffect, useState } from "react";
import { leasingApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { defaultLeasingSmsTemplate, fillLeasingSmsTemplate, SMS_TEMPLATE_MAX, type LeasingSmsKind } from "@/lib/leasing";
import { sendSmsChunks, SmsBatchError, smsSubsetToken } from "@/lib/smsBatch";
import { hasCustomizedSms, markCustomizedSms, smsTextsEqual } from "@/lib/smsEditOnce";
import { smsStatusLabel, smsToastForSend } from "@/lib/smsStatus";
import { useOnKeyChange } from "@/lib/syncKey";
import { useToast } from "@/lib/toast";
import type { AdminOrderRow, LeasingSettings } from "@/types";
import { dueDateOf, overdueDaysOf, reminderAmount } from "../goods";

type Draft = Awaited<ReturnType<typeof leasingApi.previewScheduleSms>> & { sendKey: string };
const FIELD = { due_today: "smsDueToday", overdue: "smsOverdue", arrived_unpaid: "smsArrivedUnpaid" } as const satisfies Record<LeasingSmsKind, keyof LeasingSettings>;
const NONE: ReadonlySet<string> = new Set();
const without = <T,>(record: Record<string, T>, drop: readonly string[]): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([key]) => !drop.includes(key)));
const messageOf = (error: unknown, fallback: string) => (error instanceof ApiError || error instanceof SmsBatchError ? error.message : fallback);

/** Сервер бэлэн борлуулалт, өр хаасан захиалгад сануулга илгээдэггүй. */
export const canRemind = (order: AdminOrderRow): boolean => order.isLeasing === true && !order.debtClosedAt && /^[5-9]\d{7}$/.test(order.customer.phone?.replace(/\D/g, "") ?? "");

/**
 * Төлбөр сануулах SMS. Утастай бүх захиалга эхлээд сонгоотой, илгээхгүйг нь хасна. Товч дарахад сервер эцсийн бичвэрийг
 * буцаана, түүнийг харж баталсны дараа л мессеж явна. `orders` — зөвхөн одоогийн шүүлтийн мөрүүд: хуучин мөр хэзээ ч очихгүй.
 * `visible` — захиалга нээлттэй бол загвар татахгүй, хассан хүмүүс хэвээр.
 */
export function useScheduleSms(kind: LeasingSmsKind | undefined, orders: readonly AdminOrderRow[], visible: boolean) {
  const toast = useToast();
  const [settings, setSettings] = useState<LeasingSettings | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [off, setOff] = useState<ReadonlySet<string>>(NONE);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [draft, setDraft] = useState<Draft | null>(null);
  const [progress, setProgress] = useState<{ completed: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Илгээлт бүтнээрээ хариутай дуустал нэг түлхүүр: хариу нь тасарсны дараа хэнийг нь ч дахин сонгосон сервер хоёр удаа явуулахгүй. */
  const [keys, setKeys] = useState<Record<string, string>>({});

  useOnKeyChange(kind ?? "", () => {
    setOff(NONE);
    setOverrides({});
    setDraft(null);
    setError(null);
  });

  const loadSettings = useCallback(async () => {
    setSettingsError(null);
    try {
      setSettings(await leasingApi.settings());
    } catch (e) {
      setSettingsError(messageOf(e, "Мессежийн загвар ачаалсангүй."));
    }
  }, []);
  const needed = visible && kind !== undefined;
  const missing = settings === null;
  useEffect(() => (needed && missing ? deferEffect(() => { void loadSettings(); }) : undefined), [needed, missing, loadSettings]);

  const saved = kind && settings ? settings[FIELD[kind]] : "";
  const template = (kind && edits[kind]) ?? saved;
  const ready = kind !== undefined && settings !== null;
  const sendTemplate = kind ? template.trim() || defaultLeasingSmsTemplate(kind) : "";
  const overLimit = template.length > SMS_TEMPLATE_MAX;
  const sendable = orders.filter(canRemind);
  const selected = sendable.filter((order) => !off.has(order.id));

  const standard = (order: AdminOrderRow): string => (kind ? fillLeasingSmsTemplate(sendTemplate, { ner: order.customer.name?.trim() || "харилцагч", dun: reminderAmount(order, kind), ognoo: dueDateOf(order), honog: overdueDaysOf(order) }) : "");
  /** Энэ удаад гараар зассан бичвэр. Нэг хүнд нэг л удаа засна. */
  const customText = (order: AdminOrderRow): string | null => {
    const text = overrides[order.id];
    return text && !hasCustomizedSms(order.customer.id) && !smsTextsEqual(text, standard(order)) ? text : null;
  };
  const customFor = (ids: readonly string[]) => ids.flatMap((orderId) => {
    const order = sendable.find((row) => row.id === orderId), text = order && customText(order);
    return text ? [{ orderId, text }] : [];
  });

  const skip = (ids: readonly string[]) => setOff((current) => new Set([...current, ...ids]));
  const toggle = useCallback((id: string) => setOff((current) => {
    const next = new Set(current);
    if (!next.delete(id)) next.add(id);
    return next;
  }), []);
  const toggleAll = (on: boolean) => (on ? setOff((current) => new Set([...current].filter((id) => !sendable.some((order) => order.id === id)))) : skip(sendable.map((order) => order.id)));

  const customize = (order: AdminOrderRow, text: string) => setOverrides((current) => ({ ...without(current, [order.id]), ...(smsTextsEqual(text, standard(order)) ? {} : { [order.id]: text }) }));

  const saveTemplate = async (): Promise<true | undefined> => {
    if (!kind || overLimit) return undefined;
    setError(null);
    try {
      setSettings(await leasingApi.updateSettings({ [FIELD[kind]]: template.trim() }));
      setEdits((current) => without(current, [kind]));
      return true;
    } catch (e) {
      setError(messageOf(e, "Хадгалж чадсангүй."));
      return undefined;
    }
  };

  /** Эцсийн хүмүүс, бичвэрийг серверээс авна. Мессеж хараахан явахгүй. */
  const review = async () => {
    if (!kind || !ready || overLimit || selected.length === 0) return;
    setError(null);
    try {
      const ids = selected.map((order) => order.id);
      const next = await leasingApi.previewScheduleSms(kind, ids, sendTemplate, customFor(ids));
      const sendKey = keys[kind] ?? crypto.randomUUID();
      setKeys((current) => ({ ...current, [kind]: sendKey }));
      setDraft({ ...next, sendKey });
    } catch (e) {
      setError(messageOf(e, "Урьдчилан харж чадсангүй."));
    }
  };

  const send = async () => {
    if (!kind || !draft || draft.recipients.length === 0) return;
    setError(null);
    try {
      const results = await sendSmsChunks(draft.recipients, async (chunk) => {
        const ids = chunk.map((row) => row.orderId);
        return leasingApi.sendScheduleSms(kind, ids, sendTemplate, customFor(ids), await smsSubsetToken(chunk.map((row) => ({ id: row.orderId, text: row.text })), "leasing", "order"), draft.sendKey);
      }, (completed, total) => setProgress({ completed, total }));
      const add = (key: "sent" | "skipped" | "pending" | "delivered" | "unknown") => results.reduce((total, row) => total + (row[key] ?? 0), 0);
      const failed = results.flatMap((row) => row.failed), failedIds = new Set(failed.map((row) => row.orderId)), sent = add("sent"), skipped = add("skipped");
      const done = draft.recipients.map((row) => row.orderId).filter((id) => !failedIds.has(id));
      for (const { orderId } of customFor(done)) markCustomizedSms(sendable.find((order) => order.id === orderId)!.customer.id);
      // Явсан хүмүүс сонголтоос гарна. Яваагүй нь сонгоотой үлдэж, шалтгаан нь товчны дэргэд гарна.
      skip(done);
      setOverrides((current) => without(current, done));
      setKeys((current) => without(current, [kind]));
      setDraft(null);
      const note = smsToastForSend({ sent, pending: add("pending"), delivered: add("delivered"), unknown: add("unknown"), failed: failed.length })?.message ?? smsStatusLabel("queued");
      if (failed.length > 0) setError(`${sent} хүнд илгээсэн, ${failed.length} хүнд яваагүй. ${failed.map((row) => `${customerNameLabel(row.name)}, ${row.title}: ${row.error}`).join(" ")}`);
      else toast.success(`${sent} хүнд илгээсэн. ${note}${skipped > 0 ? ` ${skipped} алгаслаа.` : ""}`);
    } catch (e) {
      setError(messageOf(e, "SMS илгээж чадсангүй."));
    } finally {
      setProgress(null);
    }
  };

  return {
    ready, settingsError, retrySettings: loadSettings, template, saved, overLimit, edit: (text: string) => kind && setEdits((current) => ({ ...current, [kind]: text })), saveTemplate,
    sendable, selected, isOn: (id: string) => !off.has(id), toggle, toggleAll, textFor: (order: AdminOrderRow) => customText(order) ?? standard(order), isCustom: (order: AdminOrderRow) => customText(order) !== null, customize,
    draft, closeDraft: () => { setDraft(null); setError(null); }, review, send, progress, error,
  };
}
