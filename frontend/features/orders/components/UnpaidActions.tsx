"use client";

import { useState } from "react";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { Button, Confirm, ErrorNote } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { PayOrder } from "./PayOrder";

/** Төлөөгүй захиалгын хоёр үйлдэл: төлбөр бүртгэх, дутуу ч «Захиалсан»-д оруулах. Хоёулаа зөвхөн ADMIN-д; сервер мөн шалгана. */
export function UnpaidActions({ id, title, customer, due, onChanged }: { id: string; title: string; customer: string | null; due: number; onChanged: () => unknown }) {
  const toast = useToast();
  const [open, setOpen] = useState<"pay" | "place" | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = `${customerNameLabel(customer)}, ${title}`;

  const place = async () => {
    setBusy(true);
    setError(null);
    try {
      await adminApi.setOrderStatus(id, "CONFIRMED", undefined, true);
      toast.success("«Захиалсан» боллоо.");
      await onChanged();
      setOpen(null);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Гүйцэтгэж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Button size="sm" aria-label={`${label}: төлбөр бүртгэх`} onClick={() => setOpen("pay")}>Төлбөр бүртгэх</Button>
      <Button size="sm" variant="outline" aria-label={`${label}: захиалсан болгох`} onClick={() => { setError(null); setOpen("place"); }}>Захиалсан болгох</Button>
      {open === "pay" && <PayOrder target={{ orderId: id, title, customer }} onClose={() => setOpen(null)} onPaid={onChanged} />}
      {open === "place" && (
        <WorkspaceDialog open title={label} busy={busy} onClose={() => setOpen(null)} className="max-w-[560px]">
          <div className="flex flex-col gap-3 p-4">
            <Confirm question={`${money(due)} дутуу ч «Захиалсан» болгох уу?`} yes="Дутуу ч захиалах" no="Болих" busyText="Хадгалж байна…" onNo={() => setOpen(null)} onYes={place}>
              Эхлээд QPay төлбөрийг шалгаарай. Үлдэгдэлтэйгээр «Захиалсан» болж, нийлүүлэгч рүү захиалах тоонд орно. Бүрэн төлөх хүртэл барааг олгохгүй.
            </Confirm>
            {error && <ErrorNote>{error}</ErrorNote>}
          </div>
        </WorkspaceDialog>
      )}
    </>
  );
}
