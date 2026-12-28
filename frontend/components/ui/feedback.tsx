"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { useSlowNotice } from "@/lib/toast";
import { useWaiting } from "@/lib/usePress";
import { CheckIcon, InfoIcon, RetryIcon, WarnIcon } from "./icons";
import { Button, Pressable } from "./press";
import { TONES, type Tone } from "./slant";

const NOTICE_BORDER: Record<Tone, string> = {
  neutral: "border-line",
  brand: "border-primary-muted",
  ok: "border-ok",
  warn: "border-warn-bd",
  info: "border-line",
  danger: "border-line",
};

/** Хуудсан дээр үлдэх мэдээлэл, анхааруулга. Түр зуурын хариуг toast-оор хэлнэ. */
export function Notice({
  tone = "info",
  title,
  children,
  action,
  id,
}: {
  tone?: Tone;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  id?: string;
}) {
  return (
    <div
      id={id}
      role={tone === "danger" ? "alert" : undefined}
      className={`flex flex-wrap items-start gap-x-3 gap-y-2 rounded-[14px] border px-4 py-3 text-[15px] leading-[1.45] ${TONES[tone]} ${NOTICE_BORDER[tone]}`}
    >
      {tone === "ok" ? <CheckIcon /> : tone === "warn" || tone === "danger" ? <WarnIcon /> : <InfoIcon />}
      <div className="min-w-0 flex-1 basis-40">
        {title && <div className="text-[16px] font-semibold">{title}</div>}
        {children}
      </div>
      {action}
    </div>
  );
}

/** Юу болсон, одоо яах. `onRetry` өгвөл «Дахин оролдох» гарна, бичсэн зүйл хэвээр. */
export function ErrorNote({ children, id, onRetry }: { children: ReactNode; id?: string; onRetry?: () => unknown }) {
  return (
    <Notice
      id={id}
      tone="danger"
      action={
        onRetry && (
          <Pressable onClick={onRetry} className="-my-2 -mr-2 flex min-h-11 items-center gap-1.5 rounded-[10px] px-2 font-semibold underline underline-offset-3">
            <RetryIcon />
            Дахин оролдох
          </Pressable>
        )
      }
    >
      {children}
    </Notice>
  );
}

/**
 * Мөнгө, устгах, SMS-ийн өмнө хуудсан дээрээ асууна. Нээгдэхэд фокус «Үгүй» дээр очно: санамсаргүй
 * Enter юу ч хийхгүй. Escape болино.
 */
export function Confirm({
  question,
  children,
  yes,
  no = "Үгүй",
  danger,
  disabled,
  busyText,
  onYes,
  onNo,
}: {
  question: string;
  children?: ReactNode;
  yes: string;
  no?: string;
  danger?: boolean;
  /** «Тийм» түр түгжээтэй: `useSettled`. */
  disabled?: boolean;
  /** Хүлээх үеийн бичвэр: «Цуцалж байна…». */
  busyText: string;
  onYes: () => unknown;
  onNo: () => void;
}) {
  const titleId = useId();
  // Үйлдэл явж байхад «Үгүй» гэвэл асуулт хаагдаад, үйлдэл нь хийгдчихнэ.
  const [running, setRunning] = useState(false);
  const answerYes = async () => {
    setRunning(true);
    try {
      await onYes();
    } finally {
      setRunning(false);
    }
  };
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const opener = document.activeElement;
    box.current?.querySelector<HTMLButtonElement>("[data-no]")?.focus();
    return () => {
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
    };
  }, []);
  return (
    <div
      ref={box}
      role="alertdialog"
      aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        if (!running) onNo();
      }}
      className={`flex w-full basis-full flex-wrap items-center justify-between gap-3 rounded-[14px] border p-4 ${danger ? "border-line bg-danger-bg" : "border-primary-muted bg-primary-soft"}`}
    >
      <div className="min-w-0 flex-1 basis-56 text-[15px] leading-[1.45] text-ink-2">
        <div id={titleId} className="text-[17px] font-semibold text-ink">{question}</div>
        {children}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button data-no="" variant="outline" disabled={running} onClick={onNo}>{no}</Button>
        <Button variant={danger ? "danger" : "primary"} disabled={disabled && !running} busyText={busyText} onClick={answerYes}>{yes}</Button>
      </div>
    </div>
  );
}

/** Асуулт нь дарсан товчныхоо оронд гарна. Мөр дотор багтахгүй газар `Confirm`-ийг өөрөө байрлуулна. */
export function AskButton({
  children,
  question,
  detail,
  yes,
  danger,
  busyText,
  onYes,
  ...button
}: Omit<Parameters<typeof Button>[0], "onClick" | "busyText" | "loading"> & {
  question: string;
  detail?: ReactNode;
  yes: string;
  danger?: boolean;
  busyText: string;
  onYes: () => unknown;
}) {
  const [open, setOpen] = useState(false);
  const closed = useRef(false);
  const close = () => {
    closed.current = true;
    setOpen(false);
  };
  // Асуулт хаагдахад гарын фокус дарсан товч дээрээ буцна.
  const returnFocus = (element: HTMLButtonElement | null) => {
    if (closed.current) element?.focus();
    closed.current = false;
  };
  if (!open) return <Button {...button} ref={returnFocus} onClick={() => setOpen(true)}>{children}</Button>;
  return (
    <Confirm question={question} yes={yes} danger={danger} busyText={busyText} onNo={close} onYes={async () => {
      await onYes();
      close();
    }}>
      {detail}
    </Confirm>
  );
}

/**
 * Маягтын доод самбар. Алдаа нь товчныхоо дэргэд гарна: самбарын ард, эсвэл дэлгэцийн гадна үлдэхгүй.
 */
export function ActionBar({ error, children, className = "", hidden }: { error?: ReactNode; children: ReactNode; className?: string; hidden?: boolean }) {
  return (
    <div
      data-bottom-bar
      hidden={hidden}
      className={`sticky bottom-3 z-10 flex-wrap items-center gap-3 rounded-[14px] border border-line bg-bg p-3 ${hidden ? "" : "flex"} ${className}`}
    >
      {error && <div className="w-full"><ErrorNote>{error}</ErrorNote></div>}
      {children}
    </div>
  );
}

/** Ачаалж буй агуулгын оронд харагдах саарал хэлбэр. Хэмжээ нь бодит агуулгатайгаа тэнцүү байна. */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden className={`shimmer rounded-[10px] bg-surface-2 ${className}`} />;
}

/**
 * Дахин ачаалах, шүүх, хуудаслахад хуучин жагсаалт бүдгэрч үлдэнэ. Skeleton зөвхөн анх удаа.
 */
export function Stale({ busy, children, className = "" }: { busy: boolean; children: ReactNode; className?: string }) {
  const shown = useWaiting(busy);
  useSlowNotice(shown);
  return (
    <div className={`relative ${className}`} aria-busy={busy || undefined}>
      {shown && (
        <div aria-hidden className="absolute inset-x-0 top-0 z-10 h-[3px] overflow-hidden rounded-full bg-primary-soft">
          <span className="sweep block h-full w-1/3 bg-primary" />
        </div>
      )}
      <div className={`transition-opacity duration-150 ${shown ? "opacity-60" : ""}`}>{children}</div>
    </div>
  );
}
