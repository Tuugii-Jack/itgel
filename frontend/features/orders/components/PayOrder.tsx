"use client";

import { useState } from "react";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { ErrorNote, Notice, Skeleton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel } from "@/lib/format";
import { orderReplyLost } from "@/lib/orderAttempt";
import { useToast } from "@/lib/toast";
import { useKeyed } from "@/lib/useKeyed";
import { CHECK_AGAIN, outdated } from "../lib/outdated";
import { RecordPayment } from "./RecordPayment";

export type PayTarget = { orderId: string; title: string; customer: string | null };
const fetchLedger = (orderId: string) => adminApi.ledger(orderId);

/** Жагсаалт, хүний хуудаснаас нэг худалдан авалтад төлбөр бүртгэх цонх. Зөвхөн ADMIN; сервер мөн шалгана. */
export function PayOrder({ target, onClose, onPaid }: { target: PayTarget; onClose: () => void; onPaid: () => unknown }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { data: ledger, error: loadError, reload } = useKeyed(target.orderId, fetchLedger);
  const name = customerNameLabel(target.customer), recipients = ledger?.manualPayment?.allowed ? ledger.manualPayment.recipients.filter((row) => row.dueAmount > 0) : [];

  const save: Parameters<typeof RecordPayment>[0]["onSubmit"] = async (body, key) => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.recordPayment(target.orderId, body, key);
      toast.success("Төлбөр бүртгэгдлээ.");
      await onPaid();
      onClose();
    } catch (e) {
      const text = e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.", lost = orderReplyLost(e);
      // Дүн өөрчлөгдсөн, эсвэл хариу нь тасарсан: одоогийн үлдэгдлийг харуулна.
      if (lost || outdated(e)) { await reload(); void onPaid(); }
      setError(lost ? `${text} ${CHECK_AGAIN}` : text);
    } finally {
      setBusy(false);
    }
  };

  return (
    <WorkspaceDialog open title={`${name}, ${target.title}`} busy={busy} onClose={onClose} className="max-w-[520px]">
      {loadError ? <div className="p-5"><ErrorNote onRetry={reload}>{loadError}</ErrorNote></div>
        : !ledger ? <div className="p-5"><Skeleton className="h-60" /></div>
        : recipients.length === 0 ? <div className="flex flex-col gap-3 p-5">{error && <ErrorNote>{error}</ErrorNote>}<Notice tone="info" title={ledger.totals.dueAmount > 0 ? "Энэ захиалгад гараар төлбөр бүртгэхгүй." : "Үлдэгдэлгүй."} /></div>
        : <RecordPayment key={`${ledger.totals.paidAmount}-${ledger.totals.refundedAmount}-${ledger.totals.dueAmount}`} orderTitle={target.title} customer={name} recipients={recipients} disabled={busy} error={error ?? undefined} onSubmit={save} />}
    </WorkspaceDialog>
  );
}
