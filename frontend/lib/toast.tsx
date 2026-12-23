"use client";

import Link from "next/link";
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SLOW_AFTER_MS } from "@/lib/press";
import { CheckIcon, CloseIcon, WarnIcon } from "@/components/ui/icons";

/*
 * Дэлгэцийн доод талын мэдэгдэл: амжилт 3 секунд, алдаа хаатал үлдэнэ.
 * Маягтын алдааг орлохгүй: тэр нь талбарынхаа дэргэд ErrorNote-оор гарна.
 */

type ToastKind = "success" | "error";
type ToastAction = { label: string; href: string };
type Toast = { id: number; kind: ToastKind; message: string; action?: ToastAction };

interface ToastApi {
  success: (message: string, action?: ToastAction) => void;
  error: (message: string) => void;
}

const ToastContext = createContext<(ToastApi & { slow: (change: 1 | -1) => void }) | null>(null);

const SUCCESS_MS = 3_000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [slow, setSlow] = useState(0);
  const nextId = useRef(1);

  const api = useMemo(() => {
    const close = (id: number) => setToasts((prev) => prev.filter((t) => t.id !== id));
    const push = (kind: ToastKind, message: string, action?: ToastAction) => {
      const id = nextId.current++;
      setToasts((prev) => [
        // Дахин оролдоод болсон бол өмнөх алдаа хуучирсан.
        ...prev.filter((t) => t.message !== message && !(kind === "success" && t.kind === "error")).slice(-2),
        { id, kind, message, action },
      ]);
      if (kind === "success") setTimeout(() => close(id), SUCCESS_MS);
    };
    return {
      close,
      success: (message: string, action?: ToastAction) => push("success", message, action),
      error: (message: string) => push("error", message),
      slow: (change: 1 | -1) => setSlow((n) => n + change),
    };
  }, []);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        aria-live="polite"
        className="toasts pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4"
      >
        {slow > 0 && (
          <div className="toast-in flex min-h-14 w-full max-w-[420px] items-center gap-3 rounded-[14px] border border-warn-bd bg-warn-bg px-4 py-2 text-[16px] font-semibold text-warn">
            <span aria-hidden className="spin size-5 shrink-0 rounded-full border-2 border-current border-r-transparent" />
            Удаж байна. Хүлээгээрэй…
          </div>
        )}
        {toasts.map((toast) => (
          <div
            key={toast.id}
            className={`toast-in pointer-events-auto flex min-h-14 w-full max-w-[420px] items-center gap-3 rounded-[14px] py-1.5 pr-1.5 pl-4 text-[16px] leading-[1.4] font-semibold
              ${toast.kind === "success" ? "bg-secondary text-white" : "border border-danger/25 bg-danger-bg text-danger"}`}
          >
            {toast.kind === "success" ? <CheckIcon /> : <WarnIcon />}
            <span className="min-w-0 flex-1">{toast.message}</span>
            {toast.action && (
              <Link href={toast.action.href} onClick={() => api.close(toast.id)} className="flex min-h-11 items-center px-2.5 font-bold text-current underline underline-offset-3">
                {toast.action.label}
              </Link>
            )}
            {toast.kind === "error" && (
              // eslint-disable-next-line no-restricted-syntax -- Button энэ файлыг хэрэглэдэг тул эргэж импортлохгүй
              <button type="button" aria-label="Хаах" onClick={() => api.close(toast.id)} className="press flex size-11 shrink-0 items-center justify-center rounded-[10px] border-0 bg-transparent text-current">
                <CloseIcon />
              </button>
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

function useToastContext() {
  const api = useContext(ToastContext);
  if (!api) throw new Error("useToast нь ToastProvider дотор л ажиллана.");
  return api;
}

export const useToast = (): ToastApi => useToastContext();

/** Хүлээлт 5 секунд өнгөрвөл хуудас гацаагүйг хэлнэ. Хэд нь ч хүлээж байсан нэг л мэдэгдэл гарна. */
export function useSlowNotice(waiting: boolean): void {
  const { slow } = useToastContext();
  useEffect(() => {
    if (!waiting) return;
    let shown = false;
    const timer = setTimeout(() => {
      shown = true;
      slow(1);
    }, SLOW_AFTER_MS);
    return () => {
      clearTimeout(timer);
      if (shown) slow(-1);
    };
  }, [waiting, slow]);
}
