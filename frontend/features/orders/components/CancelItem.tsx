"use client";

import { useState } from "react";
import { Confirm, ErrorNote, Input } from "@/components/ui";

/** Нэг барааг цуцлах асуулт: шалтгаантай. Амжилтгүй бол бичсэн шалтгаан хэвээр. */
export function CancelItem({ name, error, onCancel, onClose }: {
  name: string;
  error?: string;
  onCancel: (reason: string | undefined, refund: boolean) => Promise<boolean>;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("");
  return (
    <Confirm question={`«${name}» барааг цуцлах уу?`} yes="Цуцлаад буцаах" busyText="Цуцалж байна…" danger onNo={onClose} onYes={async () => { if (await onCancel(reason.trim() || undefined, true)) onClose(); }}>
      Барааны мөнгө төлөгдсөн бол буцаалтаар бүртгэгдэнэ. Систем мөнгө шилжүүлэхгүй.
      <div className="mt-3"><Input value={reason} onChange={setReason} maxLength={200} placeholder="Шалтгаан (заавал биш)" aria-label="Цуцлах шалтгаан" /></div>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </Confirm>
  );
}
