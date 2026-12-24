import { useRef, useState } from "react";
import { adminApi } from "@/lib/api";
import { dayKey } from "@/lib/format";
import { parseDays } from "@/lib/month";
import { useKeyed } from "@/lib/useKeyed";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { addSettlementSelection, mergeSelectionOnReload, selectedRemainingTotal, type SettlementPick } from "../selection";
import { DISPLAY_STATUS_OPTIONS, type SettlementLine } from "../types";
import type { SettlementGroup } from "../view";
import { useCursorList } from "./useCursorList";

export type SettleTab = "" | "pending" | "history";
export const RESULT_OPTIONS = [{ value: "", label: "Бүх төлөлт" }, { value: "CONFIRMED", label: "Баталгаажсан" }, { value: "REJECTED", label: "Буцаасан" }, { value: "SUPERSEDED", label: "Цуцалсан" }];
type Picks = ReadonlyMap<string, SettlementPick>;
const NONE: Picks = new Map();

const fetchSummary = (key: string) => adminApi.leasingSettlementSummary(JSON.parse(key));
const fetchPending = (key: string) => adminApi.leasingSettlementPayments({ status: "PENDING", ...JSON.parse(key) }).then((page) => page.rows);
const fetchLines = (key: string, cursor?: string) => adminApi.leasingSettlements({ ...JSON.parse(key), remaining: "1", cursor });
const fetchHistory = (key: string, cursor?: string) => adminApi.leasingSettlementPayments({ ...JSON.parse(key), cursor });
const fetchOptions = () => adminApi.settlementBankOptions();
const fetchOperators = () => adminApi.leasingSettlementOperators();
/** Хажуугийн мэдээлэл: хариуцагчгүй захиалга, зөрүү, төлөөгүй нөөц. */
const fetchExtras = async () => {
  const [holds, exceptions, missing] = await Promise.all([adminApi.unpaidReadyHolds(), adminApi.moneyExceptions(), adminApi.missingSettlementOwners()]);
  return { holds, missing, exceptions: exceptions.filter((row) => row.kind !== "SETTLEMENT_OWNER_MISSING") };
};

/** Лизингээс авах тооцоо, үндсэн админы талаас. Шүүлт бүгд URL-д. Сонголт нь яг энэ шүүлтийнх: шүүлт солигдмогц хоосорно. */
export function useShopSettlements(canBank: boolean) {
  const today = dayKey(new Date());
  const [tabRaw] = useWorkspaceQuery("tab");
  const [dayRaw] = useWorkspaceQuery("day");
  const [fromRaw] = useWorkspaceQuery("from");
  const [toRaw] = useWorkspaceQuery("to");
  const [statusRaw] = useWorkspaceQuery("status");
  const [resultRaw] = useWorkspaceQuery("result");
  const [q] = useWorkspaceQuery("q", "", true);
  const [owner] = useWorkspaceQuery("owner");
  const tab: SettleTab = tabRaw === "pending" || tabRaw === "history" ? tabRaw : "";
  const day = parseDays(dayRaw)[0] ?? today, from = parseDays(fromRaw)[0] ?? "", to = parseDays(toRaw)[0] ?? "";
  const status = DISPLAY_STATUS_OPTIONS.find((option) => option.value === statusRaw)?.value ?? "";
  const result = RESULT_OPTIONS.find((option) => option.value === resultRaw)?.value ?? "";
  const ownerAdminId = owner || undefined;
  const range = { from: from || undefined, to: to || undefined, ownerAdminId };

  const summary = useKeyed(JSON.stringify({ day, ownerAdminId }), fetchSummary);
  const pending = useKeyed(JSON.stringify({ ownerAdminId }), fetchPending);
  const operators = useKeyed("operators", fetchOperators);
  const options = useKeyed(canBank ? "options" : null, fetchOptions);
  const extras = useKeyed("extras", fetchExtras);
  const lines = useCursorList(tab === "" ? JSON.stringify({ ...range, status: status || undefined, q: q.trim() || undefined }) : null, fetchLines);
  const history = useCursorList(tab === "history" ? JSON.stringify({ ...range, status: result || undefined }) : null, fetchHistory);

  const scope = [owner, from, to, q.trim(), status].join("|");
  const [picked, setPicked] = useState<{ scope: string; rows: Picks }>({ scope, rows: NONE });
  const selected: Picks = picked.scope === scope ? mergeSelectionOnReload(new Map(picked.rows), lines.list?.rows ?? []) : NONE;
  const pick = (change: (rows: Picks) => Picks) => setPicked((current) => ({ scope, rows: change(current.scope === scope ? current.rows : NONE) }));
  /** Нэг эзний тооцоог л нэг гүйлгээнд нийлүүлнэ: эхлээд хариуцагчаа сонгоно. */
  const canSelect = canBank && owner !== "" && options.data?.manualBankAllowed === true;
  const canPick = canSelect && lines.fresh;
  const toggle = (group: SettlementGroup, line?: SettlementLine) => {
    if (!canPick) return;
    const rows = (line ? [line] : group.items).filter((row) => row.selectable);
    pick((current) => {
      const next = new Map(current);
      if (rows.length === 0 || !rows.every((row) => next.has(row.id))) return addSettlementSelection(next, rows);
      for (const row of rows) next.delete(row.id);
      return next;
    });
  };
  const pickAll = () => { if (canPick) pick(() => addSettlementSelection(new Map(), lines.list?.rows ?? [])); };
  const clear = () => pick(() => NONE);

  /** Мөнгөний үйлдлийн дараа: тоо, хүлээгдэж байгаа, нээлттэй жагсаалт. */
  const reload = () => Promise.all([summary.reload(), pending.reload(), lines.reload(), history.reload()]);
  const submitting = useRef(false);
  const once = async (action: () => Promise<unknown>) => {
    if (submitting.current) return;
    submitting.current = true;
    try {
      await action();
      await reload();
    } finally {
      submitting.current = false;
    }
  };
  return {
    today, tab, day, from, to, status, result, q, owner, scope, summary, pending, operators, options, extras, lines, history,
    selected, total: selectedRemainingTotal(new Map(selected)), canSelect, canPick, toggle, pickAll, clear, reload, once,
  };
}
