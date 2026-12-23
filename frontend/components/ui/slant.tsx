import type { ReactNode } from "react";

/* Налуу хэлбэр логоноос гаралтай: төлвийн шошго, хугацааны шошго, явцын зурвас. */

export type Tone = "neutral" | "brand" | "ok" | "warn" | "info" | "danger";

export const TONES: Record<Tone, string> = {
  neutral: "bg-surface-2 text-ink-2",
  brand: "bg-secondary-soft text-secondary",
  ok: "bg-ok-bg text-ok",
  warn: "bg-warn-bg text-warn",
  info: "bg-info-bg text-info",
  danger: "bg-danger-bg text-danger",
};

export function Badge({ children, tone = "neutral", className = "" }: { children: ReactNode; tone?: Tone; className?: string }) {
  return (
    <span className={`slant-end inline-flex w-fit items-center py-[3px] pr-3.5 pl-[9px] text-[13px] leading-5 font-bold ${TONES[tone]} ${className}`}>
      {children}
    </span>
  );
}

/** Тэмдэг, тоо багтаах налуу дөрвөлжин. */
export function Slant({ children, className = "" }: { children?: ReactNode; className?: string }) {
  return <span className={`slant inline-flex shrink-0 items-center justify-center ${className}`}>{children}</span>;
}

/**
 * Явцын зурвас: өнгөрсөн — primary, одоо — secondary, ирээдүй — line. `current` = -1 бол эхлээгүй.
 * Шатны нэр өнгөнөөс гадна бичвэрээр гарна. Олон шаттайд утсан дээр зөвхөн одоогийн шат, дараагийнх.
 */
export function ProgressStrip({ steps, current, label = "Явц" }: { steps: readonly string[]; current: number; label?: string }) {
  const many = steps.length > 3;
  const next = steps[current + 1];
  return (
    <div>
      <ol aria-label={label} className="m-0 flex list-none p-0">
        {steps.map((step, i) => (
          <li key={step} aria-current={i === current ? "step" : undefined} className="min-w-0 flex-1">
            <span
              aria-hidden
              className={`step-slant block ${many ? "h-4" : "h-[30px]"} ${i < current ? "bg-primary" : i === current ? "bg-secondary" : "bg-line"}`}
            />
            <span
              className={`mt-2 text-[14px] leading-tight ${many ? "hidden sm:block" : `block ${i === 0 ? "" : i === steps.length - 1 ? "text-right" : "text-center"}`}
                ${i === current ? "font-bold text-secondary" : i < current ? "font-medium text-secondary" : "font-medium text-ink-2"}`}
            >
              {step}
            </span>
          </li>
        ))}
      </ol>
      {many && current >= 0 && (
        <div aria-hidden className="mt-2 flex justify-between gap-3 text-[15px] sm:hidden">
          <span className="font-bold">{steps[current]}</span>
          {next && <span className="text-right text-ink-2">Дараа нь: {next}</span>}
        </div>
      )}
    </div>
  );
}
