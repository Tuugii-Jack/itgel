"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { SLOW_AFTER_MS } from "@/lib/press";
import { CheckIcon, CloseIcon, WarnIcon } from "@/components/ui/icons";

/*
 * Дэлгэцийн доод талын мэдэгдэл: амжилт 3 секунд, алдаа хаах эсвэл хуудас солигдох хүртэл.
 * Амжилтын мэдэгдэл доорх товчийг халхлахгүй: товчгүй зайд дээшилнэ. Зай олдохгүй бол товшилт доорх товчиндоо очно.
 * Хуудсан дээр ErrorNote-оор аль хэдийн харагдаж байгаа алдааг давхар гаргахгүй.
 */

type ToastKind = "success" | "error";
type ToastAction = { label: string; href: string };
type Toast = { id: number; kind: ToastKind; message: string; action?: ToastAction };

interface ToastApi {
  success: (message: string, action?: ToastAction) => void;
  error: (message: string) => void;
  /** Өөр хуудас, өөр захиалга руу орсон: өмнөхийн алдаа хамаагүй болно. */
  clearErrors: () => void;
}

const ToastContext = createContext<(ToastApi & { slow: (change: 1 | -1) => void }) | null>(null);

const SUCCESS_MS = 3_000;

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [slow, setSlow] = useState(0);
  const nextId = useRef(1);
  const pathname = usePathname();
  const [shownOn, setShownOn] = useState(pathname);
  if (shownOn !== pathname) {
    setShownOn(pathname);
    setToasts((prev) => prev.filter((t) => t.kind !== "error"));
  }
  const { box, lift } = useClearSpot(slow > 0 || toasts.length > 0, toasts.length > 0 && toasts.every((toast) => toast.kind === "success"));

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
      clearErrors: () => setToasts((prev) => (prev.some((t) => t.kind === "error") ? prev.filter((t) => t.kind !== "error") : prev)),
      slow: (change: 1 | -1) => setSlow((n) => n + change),
    };
  }, []);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div
        ref={box}
        aria-live="polite"
        style={lift ? { marginBottom: lift } : undefined}
        className="toasts pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4"
      >
        {slow > 0 && (
          <div className="toast-in flex min-h-14 w-full max-w-[420px] items-center gap-3 rounded-[14px] border border-warn-bd bg-warn-bg px-4 py-2 text-[16px] font-semibold text-warn">
            <span aria-hidden className="spin size-5 shrink-0 rounded-full border-2 border-current border-r-transparent" />
            Удаж байна. Хүлээгээрэй…
          </div>
        )}
        {toasts.map((toast) => <ToastItem key={toast.id} toast={toast} onClose={() => api.close(toast.id)} />)}
      </div>
    </ToastContext.Provider>
  );
}

function ToastItem({ toast, onClose }: { toast: Toast; onClose: () => void }) {
  const failed = toast.kind === "error";
  const close = useRef(onClose);
  // Хуудасны ErrorNote энэ мэдэгдэлтэй нэг зэрэг зурагддаг: зурахаас өмнө шалгаж, давхрыг нь хаана.
  useLayoutEffect(() => {
    if (failed && visibleOnPage(toast.message)) close.current();
  }, [failed, toast.message]);
  return (
    <div
      className={`toast-in flex min-h-14 w-full max-w-[420px] items-center gap-3 rounded-[14px] py-1.5 pr-1.5 pl-4 text-[16px] leading-[1.4] font-semibold
        ${failed || toast.action ? "pointer-events-auto" : ""} ${failed ? "border border-danger/25 bg-danger-bg text-danger" : "bg-secondary text-white"}`}
    >
      {failed ? <WarnIcon /> : <CheckIcon />}
      <span className="min-w-0 flex-1">{toast.message}</span>
      {toast.action && (
        <Link href={toast.action.href} onClick={onClose} className="flex min-h-11 items-center px-2.5 font-bold text-current underline underline-offset-3">
          {toast.action.label}
        </Link>
      )}
      {failed && (
        // eslint-disable-next-line no-restricted-syntax -- Button энэ файлыг хэрэглэдэг тул эргэж импортлохгүй
        <button type="button" aria-label="Хаах" onClick={onClose} className="press flex size-11 shrink-0 items-center justify-center rounded-[10px] border-0 bg-transparent text-current">
          <CloseIcon />
        </button>
      )}
    </div>
  );
}

function visibleOnPage(message: string): boolean {
  return [...document.querySelectorAll("[role=alert]")].some((note) => {
    if (!note.textContent?.includes(message)) return false;
    const { left, top, width, height } = note.getBoundingClientRect();
    const front = document.elementsFromPoint(left + width / 2, top + height / 2).find((element) => !element.closest(".toasts"));
    return Boolean(front && note.contains(front));
  });
}

const GAP = 12;

/** `rects`-ийн алийг нь ч халхлахгүй болтол дээшилсэн зай, дэлгэцийн доод ирмэгээс. */
const rise = (from: number, height: number, rects: DOMRect[]): number =>
  rects.sort((a, b) => b.top - a.top).reduce((next, rect) => {
    const edge = window.innerHeight - next;
    return rect.top < edge && rect.bottom > edge - height ? window.innerHeight - rect.top + GAP : next;
  }, from);

const rectsOf = (selector: string, keep: (element: Element) => boolean = () => true) =>
  [...document.querySelectorAll(selector)].filter(keep).map((element) => element.getBoundingClientRect()).filter((rect) => rect.height > 0);

/** Доод тогтмол самбарыг (`data-bottom-bar`) үргэлж тойрно. `buttons` — хуудасны товчийг ч тойрно. */
function useClearSpot(active: boolean, buttons: boolean) {
  const box = useRef<HTMLDivElement>(null);
  const [lift, setLift] = useState(0);
  useLayoutEffect(() => {
    if (!active) return;
    let scrolled = window.scrollY;
    let spot = 0;
    const measure = () => {
      if (!box.current) return;
      const height = box.current.offsetHeight;
      const rest = parseFloat(getComputedStyle(box.current).bottom) || 0;
      const base = rise(rest, height, rectsOf("[data-bottom-bar]"));
      // Гүйлгэж байх зуур товч бүрийн дээгүүр үсрэхгүй: зогсмогц зайгаа олно.
      if (window.scrollY === scrolled) {
        const own = box.current.firstElementChild?.getBoundingClientRect();
        const near = !buttons || !own ? [] : rectsOf("button, a.inline-flex", (element) => !element.closest(".toasts, [data-bottom-bar]"))
          .filter((rect) => rect.left < own.right && rect.right > own.left);
        const free = rise(base, height, near);
        spot = free + height < window.innerHeight / 2 ? free : 0;
      }
      scrolled = window.scrollY;
      setLift(Math.max(base, spot) - rest);
    };
    measure();
    // Самбар, товч өгөгдөл ирэхэд гарч, гүйлгэхэд байраа сольдог. Мэдэгдэл байх хэдэн секундэд л хэмжинэ.
    const timer = setInterval(measure, 150);
    return () => clearInterval(timer);
  }, [active, buttons]);
  return { box, lift };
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
