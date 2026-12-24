"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button, ErrorNote, LinkButton } from "@/components/ui";
import { phoneLabel } from "@/lib/format";
import { MN_PHONE_RE, parseMnPhone } from "@/lib/phone";

/** Нэвтрэлтийн алхмууд: дэлгүүр, утас солих, ажилтан гурвуулаа эндээс авна. */

export function StepTitle({ title, children, small, focus }: {
  title: string;
  children?: ReactNode;
  small?: boolean;
  /** Өмнөх алхмын товч алга болсон: дэлгэц уншигч, Tab эндээс үргэлжилнэ. */
  focus?: boolean;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (focus) heading.current?.focus({ preventScroll: true });
  }, [focus]);
  const shared = { ref: heading, tabIndex: focus ? -1 : undefined };
  return (
    <header>
      {small ? <h3 {...shared} className="m-0 text-[18px] leading-tight font-bold outline-none">{title}</h3> : <h1 {...shared} className="m-0 text-[30px] leading-[1.12] font-extrabold tracking-[-0.035em] text-secondary outline-none">{title}</h1>}
      {children && <div className={`leading-[1.5] text-ink-2 ${small ? "mt-1 text-[15px]" : "mt-2 text-[17px]"}`}>{children}</div>}
    </header>
  );
}

const BIG_INPUT = "tnum h-[66px] w-full rounded-[14px] border-2 border-muted bg-bg px-[18px] text-[28px] font-bold placeholder:text-ink-2/80 disabled:bg-surface-2";

/** Enter дарахад гол товч дарагдана. Товч өөрөө хүлээж, давхар даралтыг хаана. */
function BigField({ label, action, error, children, ...input }: {
  label: string;
  /** Гол товч. Enter ижил үйлдлийг эхлүүлнэ. */
  action: (press: { ref: React.Ref<HTMLButtonElement> }) => ReactNode;
  error: string | null;
  children?: ReactNode;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "children" | "className">) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={id} className="text-[17px] font-semibold">{label}</label>
      <input
        {...input}
        id={id}
        spellCheck={false}
        className={`${BIG_INPUT} ${input.maxLength === 6 ? "tracking-[0.3em]" : "tracking-[0.02em]"}`}
        aria-invalid={Boolean(error) || undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        onKeyDown={(event) => {
          if (event.key === "Enter") button.current?.click();
        }}
      />
      {children}
      {error && <ErrorNote id={`${id}-error`}>{error}</ErrorNote>}
      {action({ ref: button })}
    </div>
  );
}

export function PhoneField({ value, onChange, error, submit, busyText, onSubmit, children, label = "Утасны дугаар" }: {
  value: string;
  onChange: (phone: string) => void;
  error: string | null;
  submit: string;
  busyText: string;
  onSubmit: () => Promise<void>;
  children?: ReactNode;
  label?: string;
}) {
  return (
    <BigField
      label={label}
      error={error}
      type="tel"
      inputMode="numeric"
      autoComplete="tel"
      enterKeyHint="go"
      placeholder="9911 2233"
      value={value}
      onChange={(event) => onChange(parseMnPhone(event.target.value))}
      action={(press) => <Button {...press} full size="lg" busyText={busyText} disabled={!MN_PHONE_RE.test(value)} onClick={onSubmit}>{submit}</Button>}
    >
      {children}
    </BigField>
  );
}

/** SMS-ээр ирсэн 6 оронтой код. Зургаа дахь оронг бичмэгц өөрөө шалгана. */
export function CodeStep({ phone, title = "Кодоо оруулна уу", hint, error, onError, verify, resend, waitSec, onBack, small, submit = "Нэвтрэх", back = "Дугаар солих" }: {
  phone: string;
  title?: string;
  hint?: string;
  error: string | null;
  onError: (message: string | null) => void;
  verify: (code: string) => Promise<void>;
  /** Дахин авах хүртэл хүлээх секунд. Код яваагүй бол `null`: бичсэн код, товч хэвээр үлдэнэ. */
  resend: () => Promise<number | null>;
  /** Кодыг дахин авах хүртэл хүлээх секунд. */
  waitSec: number;
  onBack: () => void;
  small?: boolean;
  submit?: string;
  back?: string;
}) {
  const [code, setCode] = useState("");
  const [left, setLeft] = useState(waitSec);
  const tried = useRef("");
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (left <= 0) return;
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [left]);
  useEffect(() => {
    if (code.length !== 6 || tried.current === code) return;
    tried.current = code;
    button.current?.click();
  }, [code]);
  return (
    <div className="flex flex-col gap-6">
      <StepTitle title={title} small={small}><span className="tnum">{phoneLabel(phone)}</span> дугаарт SMS явууллаа.{hint && ` ${hint}`}</StepTitle>
      <BigField
        label="6 оронтой код"
        error={error}
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        enterKeyHint="go"
        maxLength={6}
        placeholder="••••••"
        autoFocus
        value={code}
        onChange={(event) => {
          setCode(event.target.value.replace(/\D/g, "").slice(0, 6));
          onError(null);
        }}
        action={() => <Button ref={button} full size="lg" busyText="Шалгаж байна…" disabled={code.length !== 6} onClick={() => verify(code)}>{submit}</Button>}
      />
      <div className="flex flex-wrap justify-between gap-x-5">
        <LinkButton className="min-h-12 text-[16px]" onClick={onBack}>{back}</LinkButton>
        <LinkButton
          className="tnum min-h-12 text-[16px]"
          disabled={left > 0}
          onClick={async () => {
            const wait = await resend();
            if (wait === null) return;
            setCode("");
            tried.current = "";
            setLeft(wait);
          }}
        >
          {left > 0 ? `Код дахин авах, ${left} сек` : "Код дахин авах"}
        </LinkButton>
      </div>
    </div>
  );
}
