"use client";
import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { IconButton } from "@/components/ui";

export function WorkspaceDialog({ open, onClose, title, children, busy = false, className = "max-w-[620px]" }: {
  open: boolean; onClose: () => void; title: string; children: ReactNode; className?: string;
  /** Үйлдэл явж байхад Escape, гадна тал, «Хаах» цонхыг хаахгүй. */
  busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (open && el && !el.open) el.showModal();
    if (!open && el?.open) el.close();
  }, [open]);
  return <dialog ref={dialog} aria-label={title} onCancel={(event) => { if (busy) event.preventDefault(); else onClose(); }}
    // Chrome хоёр дахь Escape-ийг тоохгүй байж чаддаггүй: ажил дуустал буцааж нээнэ.
    onClose={() => { if (busy) dialog.current?.showModal(); else onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}
    className={`workspace-dialog fixed inset-0 m-auto max-h-[85dvh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-line bg-bg p-0 text-ink ${className}`}>
    <div className="flex items-center justify-between border-b border-line px-5 py-4">
      <span className="text-[16px] font-medium">{title}</span>
      <IconButton label="Хаах" disabled={busy} onClick={onClose}>
        <X className="h-5 w-5" aria-hidden="true" />
      </IconButton>
    </div>
    {open && children}
  </dialog>;
}
