import { useRef, useState } from "react";
import { dayKey } from "@/lib/format";
import { parseDays } from "@/lib/month";
import { useKeyed } from "@/lib/useKeyed";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { addSettlementSelection, mergeSelectionOnReload, selectedRemainingTotal, type SettlementPick } from "./selection";
import { DISPLAY_STATUS_OPTIONS, type SettlementLine, type SettlementListPage, type SettlementOperator, type SettlementPayment, type SettlementPaymentPage, type SettlementSummary } from "./types";
import { useCursorList } from "./useCursorList";
import type { SettlementGroup } from "./view";

export type SettleTab = "" | "pending" | "history";
export const RESULT_OPTIONS = [{ value: "", label: "Бүх төлөлт" }, { value: "CONFIRMED", label: "Баталгаажсан" }, { value: "REJECTED", label: "Буцаасан" }, { value: "SUPERSEDED", label: "Цуцалсан" }];
type Picks = ReadonlyMap<string, SettlementPick>;
const NONE: Picks = new Map();

/** Нэг тооцоог хоёр талаас: үндсэн админ авна, лизинг төлнө. Хаяг нь өөр, шүүлт, сонголтын дүрэм нь нэг. `key` нь JSON. */
export type SettlementSource = {
  summary: (key: string) => Promise<SettlementSummary>;
  pending: (key: string) => Promise<SettlementPayment[]>;
  lines: (key: string, cursor?: string) => Promise<SettlementListPage>;
  history: (key: string, cursor?: string) => Promise<SettlementPaymentPage>;
  operators: () => Promise<SettlementOperator[]>;
};

/** Шүүлт бүгд URL-д. `source` тогтмол байна. */
export function useSettlementLists(source: SettlementSource, withOperators = true) {
  const today = dayKey(new Date());
  const [tabRaw] = useWorkspaceQuery("tab");
  const [dayRaw] = useWorkspaceQuery("day");
  const [fromRaw] = useWorkspaceQuery("from");
  const [toRaw] = useWorkspaceQuery("to");
  const [statusRaw] = useWorkspaceQuery("status");
  const [resultRaw] = useWorkspaceQuery("result");
  const [q] = useWorkspaceQuery("q", "", true);
  const [ownerRaw] = useWorkspaceQuery("owner");
  const owner = withOperators ? ownerRaw : "";
  const tab: SettleTab = tabRaw === "pending" || tabRaw === "history" ? tabRaw : "";
  const day = parseDays(dayRaw)[0] ?? today, from = parseDays(fromRaw)[0] ?? "", to = parseDays(toRaw)[0] ?? "";
  const status = DISPLAY_STATUS_OPTIONS.find((option) => option.value === statusRaw)?.value ?? "";
  const result = RESULT_OPTIONS.find((option) => option.value === resultRaw)?.value ?? "";
  const ownerAdminId = owner || undefined;
  const range = { from: from || undefined, to: to || undefined, ownerAdminId };

  const summary = useKeyed(JSON.stringify({ day, ownerAdminId }), source.summary);
  const pending = useKeyed(JSON.stringify({ ownerAdminId }), source.pending);
  const operators = useKeyed(withOperators ? "operators" : null, source.operators);
  const lines = useCursorList(tab === "" ? JSON.stringify({ ...range, status: status || undefined, q: q.trim() || undefined }) : null, source.lines);
  const history = useCursorList(tab === "history" ? JSON.stringify({ ...range, status: result || undefined }) : null, source.history);
  /** Мөнгөний үйлдлийн дараа: тоо, хүлээгдэж байгаа, нээлттэй жагсаалт. */
  const reload = () => Promise.all([summary.reload(), pending.reload(), lines.reload(), history.reload()]);
  return { today, tab, day, from, to, status, result, q, owner, scope: [owner, from, to, q.trim(), status].join("|"), summary, pending, operators, lines, history, reload };
}

/** Сонголт нь яг энэ шүүлтийнх (`scope`): шүүлт солигдмогц хоосорно. Мөр шинэчлэгдэж байхад чагтлагдахгүй. */
export function useSettlementPicks(scope: string, lines: ReturnType<typeof useSettlementLists>["lines"], canSelect: boolean) {
  const [picked, setPicked] = useState<{ scope: string; rows: Picks }>({ scope, rows: NONE });
  // Өөр шүүлт рүү явж ирэхэд хуучин сонголт сэргэхгүй: мөнгөний сонголтыг хүн шинээр хийнэ.
  if (picked.scope !== scope) setPicked({ scope, rows: NONE });
  const selected: Picks = picked.scope === scope ? mergeSelectionOnReload(new Map(picked.rows), lines.list?.rows ?? []) : NONE;
  const pick = (change: (rows: Picks) => Picks) => setPicked((current) => ({ scope, rows: change(current.scope === scope ? current.rows : NONE) }));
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
  return { selected, total: selectedRemainingTotal(new Map(selected)), canSelect, canPick, toggle, pickAll, clear };
}

/** Мөнгөний үйлдэл нэг дор нэг л явна, дууссаных нь дараа жагсаалт шинэчлэгдэнэ. `checkAfter` — ийм алдааны дараа ч бодит байдлаа дахин уншина. */
export function useOneAction(reload: () => Promise<unknown>, checkAfter: (error: unknown) => boolean = () => false) {
  const submitting = useRef(false);
  const [busy, setBusy] = useState(false);
  const once = async (action: () => Promise<unknown>) => {
    if (submitting.current) return;
    submitting.current = true;
    setBusy(true);
    try {
      await action().catch(async (error) => {
        if (checkAfter(error)) await reload();
        throw error;
      });
      await reload();
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return { once, busy };
}
