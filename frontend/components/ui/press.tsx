"use client";

import type { ButtonHTMLAttributes, MouseEvent, ReactNode, Ref } from "react";
import { useWaiting, usePress } from "@/lib/usePress";
import { useSlowNotice } from "@/lib/toast";
import { doneText, waitingText } from "@/lib/waitingText";
import { CheckIcon } from "./icons";

/*
 * Дарж болох бүх зүйл эндээс гарна (docs/DESIGN.md «Дарсны дараах хариу»).
 * `onClick` Promise буцаавал товч өөрөө хүлээж, давхар даралтыг хаана: `onClick={save}`.
 * `onClick={() => void save()}` гэвэл товч хүлээхээ мэдэхгүй тул ESLint зөвшөөрөхгүй.
 */

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={`spin inline-block size-4 shrink-0 rounded-full border-2 border-current border-r-transparent ${className}`}
    />
  );
}

type NativeProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "onClick" | "type" | "children"> & {
  children?: ReactNode;
  type?: "button" | "submit";
  /** Маягтын илгээлт зэрэг товчноос өөр газар эхэлсэн үйлдэл. */
  loading?: boolean;
  ref?: Ref<HTMLButtonElement>;
};

function useButton({ disabled, loading = false, type = "button" }: Pick<NativeProps, "disabled" | "loading" | "type">) {
  const { phase, run } = usePress();
  const outside = useWaiting(loading);
  const locked = phase === "busy" || phase === "waiting";
  const waiting = phase === "waiting" || (loading && outside);
  useSlowNotice(waiting);
  return {
    phase,
    run,
    waiting,
    pressed: locked || loading,
    attrs: {
      type,
      // Өөрөө хүлээж буй товчийг `disabled` болговол гарын фокус алдагдана: даралтыг `run` хаадаг.
      disabled: (disabled || loading) && !locked,
      "aria-disabled": locked || undefined,
      "aria-busy": locked || loading || undefined,
      "aria-live": phase !== "idle" ? ("polite" as const) : undefined,
    },
  };
}

const VARIANTS = {
  primary: "border-primary bg-primary text-secondary hover:bg-primary/85 active:bg-primary-muted data-pressed:bg-primary-muted",
  dark: "border-secondary bg-secondary text-white hover:bg-secondary/90 active:bg-secondary/80 data-pressed:bg-secondary/80",
  soft: "border-primary-muted bg-primary-soft text-secondary active:bg-primary-muted data-pressed:bg-primary-muted",
  outline: "border-[#d6d3d1] bg-bg text-ink hover:bg-surface active:bg-primary-soft data-pressed:bg-primary-soft",
  ghost: "border-transparent bg-transparent text-ink hover:bg-surface-2 active:bg-primary-soft data-pressed:bg-primary-soft",
  danger: "border-[#d6d3d1] bg-bg text-danger hover:bg-danger-bg active:bg-danger-bg data-pressed:bg-danger-bg",
};

/** `bar` — утасны гол товч. `lg` — нэг дэлгэцийн ганц гол үйлдэл. */
const SIZES = {
  sm: "min-h-11 px-3.5 text-[15px] font-semibold rounded-[10px]",
  md: "min-h-12 px-4 text-[16px] font-semibold rounded-[10px]",
  bar: "min-h-[54px] px-5 text-[17px] font-bold rounded-[14px]",
  lg: "min-h-[58px] px-5 text-[18px] font-bold rounded-[14px]",
};

type Look = { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES; full?: boolean };

const base = ({ variant = "primary", size = "md", full }: Look) =>
  `press relative items-center justify-center border py-1.5 text-center leading-tight no-underline ${SIZES[size]} ${VARIANTS[variant]} ${full ? "w-full" : ""}`;

/** Холбоосыг товч шиг харагдуулна: `<Link className={buttonClass()}>`. Дотор нь товч хийхгүй. */
export const buttonClass = (look: Look = {}): string => `inline-flex gap-2 ${base(look)}`;

/** Агуулгаа халхалж, хэмжээг нь өөрчлөхгүй. Бичвэр багтахгүй бол дараагийн мөрөнд орж нуугдана. */
function Cover({ icon, children }: { icon: ReactNode; children?: ReactNode }) {
  return (
    <span className="absolute inset-0 flex flex-wrap justify-center gap-x-2 overflow-hidden">
      <span className="flex h-full items-center">{icon}</span>
      {children && <span className="flex h-full items-center whitespace-nowrap">{children}</span>}
    </span>
  );
}

/** «{icon} Шинэчлэх», «Цааш үзэх · {n}» хоёроос ч үйлдлийн нэрийг гаргана. */
const plainText = (node: ReactNode): string =>
  (Array.isArray(node) ? node : [node]).filter((part) => typeof part === "string" || typeof part === "number").join("").trim();

type ButtonProps = NativeProps & Look & {
  /** Promise буцаавал товч дуустал хүлээнэ. Promise<true> бол 1 секунд «Хадгаллаа» гэнэ. */
  onClick?: () => unknown;
  /** Хүлээх үеийн бичвэр. Өгөхгүй бол товчны нэрнээс гарна: «Хадгалах» → «Хадгалж байна…». */
  busyText?: string;
};

export function Button({
  children,
  onClick,
  type,
  variant,
  size = "md",
  disabled,
  loading,
  full,
  busyText,
  className = "",
  ...rest
}: ButtonProps) {
  const { phase, run, waiting, pressed, attrs } = useButton({ disabled, loading, type });
  const label = plainText(children);
  const text = busyText ?? waitingText(label);
  const covered = waiting || phase === "done";
  // Том товч хүлээх бичвэртээ зайг урьдчилж авна. Жижиг товчинд багтахгүй бол эргэлдэгч нь гарна.
  const reserve = text && !full && size !== "sm" && (busyText !== undefined || loading !== undefined);
  return (
    <button
      {...rest}
      {...attrs}
      onClick={onClick && (() => void run(onClick))}
      data-pressed={(pressed && !waiting) || undefined}
      className={`inline-grid ${base({ variant, size, full })} ${disabled && !pressed && phase !== "done" ? "opacity-45" : ""} ${phase === "done" ? "border-ok! bg-ok-bg! text-ok!" : ""} ${className}`}
    >
      <span className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 ${covered ? "invisible" : ""}`}>
        {children}
      </span>
      {reserve && (
        <span aria-hidden className="invisible col-start-1 row-start-1 h-0 pl-6 whitespace-nowrap">{text}</span>
      )}
      {covered && (
        <Cover icon={waiting ? <Spinner /> : <CheckIcon />}>{waiting ? text ?? label : doneText(label)}</Cover>
      )}
    </button>
  );
}

type PressableProps = NativeProps & {
  onClick?: (event: MouseEvent<HTMLButtonElement>) => unknown;
};

/** Карт, мөр, өөрийн хэлбэртэй товч. Хэлбэрийг дуудагч өгнө, дарсны хариу нь `Button`-той адил. */
export function Pressable({ children, onClick, type, disabled, loading, className = "", ...rest }: PressableProps) {
  const { run, waiting, pressed, attrs } = useButton({ disabled, loading, type });
  return (
    <button
      {...rest}
      {...attrs}
      onClick={onClick && ((event) => void run(() => onClick(event)))}
      data-pressed={pressed || undefined}
      className={`press relative data-pressed:opacity-60 ${className}`}
    >
      {children}
      {waiting && <Cover icon={<Spinner className="text-secondary" />} />}
    </button>
  );
}

/** Доогуур зураастай жижиг үйлдэл. Дарах талбар нь 44px, харагдах өндөр нь мөрийнхөө хэмжээтэй. */
export function LinkButton({ tone = "default", className = "", ...props }: PressableProps & { tone?: "default" | "danger" }) {
  return (
    <Pressable
      {...props}
      className={`text-left font-medium underline underline-offset-3 before:absolute before:-inset-x-1 before:top-1/2 before:h-11 before:-translate-y-1/2 disabled:no-underline disabled:opacity-60 ${tone === "danger" ? "text-danger" : "text-secondary"} ${className}`}
    />
  );
}

export function IconButton({ label, className = "", ...props }: PressableProps & { label: string }) {
  return (
    <Pressable
      {...props}
      aria-label={label}
      title={label}
      className={`grid size-11 shrink-0 place-items-center rounded-[10px] text-ink-2 hover:bg-surface-2 active:bg-primary-soft disabled:opacity-40 ${className}`}
    />
  );
}
