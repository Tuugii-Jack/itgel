"use client";

import { useState } from "react";
import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { Button, ErrorNote, LinkButton, Textarea } from "@/components/ui";
import { useOnKeyChange } from "@/lib/syncKey";
import { customerNameLabel, phoneLabel } from "@/lib/format";

export const SMS_SEND_MAX_CHARS = 210;

/** Нэг хүнд очих SMS: харж, нэг удаа засаж баталсны дараа л үйлдэл явна. */
export function SmsPreviewDialog({ title, name, phone, defaultText, canEdit, busy = false, error, confirmLabel, onClose, onConfirm }: {
  title: string;
  name: string | null;
  phone: string | null;
  defaultText: string;
  canEdit: boolean;
  busy?: boolean;
  /** Илгээж чадаагүй шалтгаан: бичвэр хэвээр үлдэнэ. */
  error?: string;
  confirmLabel: string;
  onClose: () => void;
  onConfirm: (text: string) => unknown;
}) {
  const [text, setText] = useState(defaultText);
  useOnKeyChange(defaultText, () => setText(defaultText));
  const chars = [...text.trim()].length;
  const over = canEdit && chars > SMS_SEND_MAX_CHARS;

  return (
    <WorkspaceDialog open onClose={onClose} busy={busy} title={title} className="max-w-[460px]">
      <div className="flex flex-col gap-3 p-4 lg:p-5">
        <div className="tnum text-[16px] font-bold wrap-anywhere">{customerNameLabel(name)}{phone ? `, ${phoneLabel(phone)}` : ""}</div>
        {canEdit ? (
          <>
            <Textarea value={text} onChange={setText} rows={6} resize="y" />
            <div className="flex items-center justify-between gap-3 text-[14px]">
              <span className={`tnum ${over ? "font-semibold text-danger" : "text-ink-2"}`}>{chars} / {SMS_SEND_MAX_CHARS} тэмдэгт</span>
              <LinkButton onClick={() => setText(defaultText)}>Үндсэн бичвэр</LinkButton>
            </div>
            <p className="m-0 text-[14px] leading-[1.45] text-ink-2">Энэ хүнд нэг удаа засна. Дараагийн удаа үндсэн загвараар явна.</p>
          </>
        ) : (
          <>
            <p className="m-0 rounded-[16px] rounded-tl-[4px] bg-primary-soft px-4 py-3.5 text-[16px] leading-[1.5] wrap-anywhere whitespace-pre-wrap">{defaultText}</p>
            <p className="m-0 text-[14px] leading-[1.45] text-ink-2">Энэ хүнд аль хэдийн зассан тул үндсэн загвараар илгээнэ.</p>
          </>
        )}
        {over && <ErrorNote>Мессеж {SMS_SEND_MAX_CHARS} тэмдэгтээс хэтрэхгүй.</ErrorNote>}
        {error && <ErrorNote>{error}</ErrorNote>}
        <div className="flex gap-2">
          <Button variant="outline" full disabled={busy} onClick={onClose}>Болих</Button>
          <Button full disabled={over || !text.trim() || !defaultText} onClick={() => onConfirm(canEdit ? text.trim() : defaultText)}>{confirmLabel}</Button>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
