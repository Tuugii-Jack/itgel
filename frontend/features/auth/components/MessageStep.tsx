"use client";

import { useState, type ReactNode } from "react";
import { Qr } from "@/components/Qr";
import { Button, buttonClass, LinkButton, Notice, Spinner } from "@/components/ui";
import { CheckIcon, MessageIcon, WarnIcon } from "@/components/ui/icons";
import { money, phoneLabel } from "@/lib/format";
import { useClosing } from "@/lib/useClosing";
import type { Finish } from "../api";
import type { Attempt } from "../attempt";
import { useMessageCheck } from "../useMessageCheck";
import { StepTitle } from "./steps";

const clock = (until: string): string => {
  const left = Math.max(0, Math.ceil((Date.parse(until) - Date.now()) / 1000));
  return left > 0 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")} үлдлээ` : "Хугацаа дуусаж байна";
};

/** Хэрэглэгч заасан бичвэрийг 144773 руу өөрөө илгээнэ. Мессеж ирмэгц хуудас өөрөө үргэлжилнэ. */
export function MessageStep<T>({ attempt, danger, back, code, small, moved, ...check }: {
  attempt: Attempt;
  /** Өөр хүний гуйлтаар илгээвэл юу болох. */
  danger: string;
  back: { label: string; onClick: () => void };
  /** Кодоор үргэлжлүүлэх нөөц зам нээлттэй бол. */
  code?: () => Promise<void>;
  small?: boolean;
  /** Өмнөх алхмаас ирсэн. Дахин нээгдсэн хуудас бол фокус булаахгүй. */
  moved: boolean;
  finish: (id: string) => Promise<Finish<T>>;
  onVerified: (result: T) => Promise<void> | void;
  onExpired: () => void;
  onLost: (message: string) => void;
}) {
  const { phase, note, check: checkNow } = useMessageCheck({ attempt, ...check });
  // Мессеж хожуу ирж болох тул «чадахгүй байна» үед ч шалгасаар байна.
  const [stuck, setStuck] = useState<boolean | null>(null);
  const focus = moved || stuck !== null;
  const phone = <strong className="tnum">{phoneLabel(attempt.phone)}</strong>;
  const fee = <strong className="tnum">{money(attempt.operatorFee)}</strong>;

  if (stuck) {
    return (
      <div className="flex max-w-[560px] flex-col gap-5">
        <StepTitle title="Мессеж ирсэнгүй" small={small} focus>Дараахыг шалгаад дахин илгээнэ үү.</StepTitle>
        <ol className="m-0 flex list-none flex-col gap-3.5 p-0 text-[17px] leading-[1.45]">
          {[<>{phone} дугаараас илгээсэн үү? Өөр SIM байж болно.</>, <>Бичвэр яг таарч байна уу? Эхний үсэг нь ч жижиг.</>, <>Утсанд {fee}-ийн нэгж байна уу?</>].map((text, i) => (
            <li key={i} className="grid grid-cols-[14px_minmax(0,1fr)] gap-3"><span aria-hidden className="slant-mark mt-0.5 h-5 w-3.5 bg-primary" /><span>{text}</span></li>
          ))}
        </ol>
        <a href={attempt.smsUri} onClick={() => setStuck(false)} className={`${buttonClass({ size: "lg", full: true })} lg:hidden`}>Мессежээ дахин нээх</a>
        <Button size="lg" variant="outline" full onClick={() => setStuck(false)} className="max-lg:hidden">Мессежээ дахин харах</Button>
        {code && <Button size="lg" variant="outline" full busyText="Код илгээж байна…" onClick={code}>Кодоор нэвтрэх</Button>}
        <Status phase={phase} note={note} until={attempt.expiresAt} onCheck={checkNow} />
      </div>
    );
  }

  return (
    // Компьютерт QR: нэвтрэх хуудсанд хажууд нь, сагс, профайл дотор дээр нь хэвтээгээр.
    <div className={small ? "max-w-[560px]" : "lg:grid lg:grid-cols-[minmax(0,320px)_minmax(0,560px)] lg:items-start lg:gap-14"}>
      <div className={`hidden bg-primary-soft ${small ? "mb-5 items-center gap-5 rounded-[20px] p-5 lg:flex" : "rounded-[28px] p-7 text-center lg:block"}`}>
        <div className={`aspect-square shrink-0 rounded-[16px] bg-white ${small ? "w-[150px] p-2.5" : "mx-auto w-full max-w-[260px] p-3.5"}`}><Qr value={attempt.smsUri} label="Мессеж бэлдэж нээх QR код" bare /></div>
        <p className={`mb-0 ${small ? "mt-0" : "mt-4"} text-[17px] leading-[1.45] font-semibold text-secondary`}>Утасныхаа камераар уншуулна. Мессеж бэлэн гарна, илгээх товч л дарна.</p>
      </div>
      <div className="flex flex-col gap-4">
        <StepTitle title="Мессежээ илгээнэ үү" small={small} focus={focus}><span className="max-lg:hidden">Эсвэл утаснаасаа гараар бичиж илгээж болно.</span></StepTitle>
        <dl className="m-0 rounded-[16px] bg-primary-soft px-[18px] py-1">
          <Line label="Энэ дугаараас" value={phoneLabel(attempt.phone)} />
          <Line label="Хэнд" value={attempt.shortcode} copy />
          <Line label="Мессеж" value={attempt.text} hint="Гараар бичих бол яг ингэж, жижиг үсгээр." copy />
        </dl>
        <div className="lg:hidden">
          <a href={attempt.smsUri} className={buttonClass({ size: "lg", full: true })}><MessageIcon />Мессеж нээх</a>
          <p className="mt-2.5 mb-0 text-center text-[16px] leading-[1.45] text-ink-2">Бичвэр бэлэн гарна. Та илгээх товч л дарна.</p>
        </div>
        <Status phase={phase} note={note} until={attempt.expiresAt} onCheck={checkNow} />
        <p className="m-0 text-[16px] leading-[1.5]">2 SIM-тэй бол {phone}-аас илгээнэ. Мессежийн {fee} утаснаас гарна.</p>
        <div className="flex gap-3 rounded-[12px] border border-warn-bd bg-warn-bg px-4 py-3.5 text-[16px] leading-[1.45] text-warn"><WarnIcon /><span>{danger}</span></div>
        <div className="flex flex-wrap justify-between gap-x-5">
          <LinkButton className="min-h-12 text-[16px]" onClick={back.onClick}>{back.label}</LinkButton>
          <LinkButton className="min-h-12 text-[16px]" onClick={() => setStuck(true)}>Илгээж чадахгүй байна</LinkButton>
        </div>
      </div>
    </div>
  );
}

function Status({ phase, note, until, onCheck }: { phase: "waiting" | "verified"; note: string | null; until: string; onCheck: () => Promise<void> }) {
  const left = useClosing(until, clock, "");
  if (phase === "verified") {
    return <div role="status" className="flex min-h-[70px] items-center justify-center gap-3 rounded-[14px] border border-ok bg-ok-bg text-[17px] font-bold text-ok"><CheckIcon />Мессеж ирлээ<Spinner /></div>;
  }
  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex min-h-[70px] items-center gap-3 rounded-[14px] border border-line py-2.5 pr-2.5 pl-4">
        <span aria-hidden className="pulse size-3 shrink-0 rounded-full bg-primary" />
        <span className="min-w-0 flex-1 text-[16px] leading-tight font-semibold">Мессеж хүлээж байна<span className="tnum block text-[15px] font-normal text-ink-2">{left}</span></span>
        <Button size="sm" variant="outline" className="min-h-12 min-w-[116px]" onClick={onCheck}>Шалгах</Button>
      </div>
      {note && <Notice tone="warn">{note}</Notice>}
    </div>
  );
}

function Line({ label, value, hint, copy }: { label: string; value: string; hint?: string; copy?: boolean }): ReactNode {
  const [done, setDone] = useState(false);
  const onCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return; // Clipboard хаалттай: бичвэр нүдэн дээр байгаа.
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    // Томруулсан бичвэрт товч доош бууна: илгээх код дундуураа тасарвал буруу бичнэ.
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-primary-muted py-3.5 last:border-b-0">
      <div className="grow basis-0">
        <dt className="text-[15px] text-ink-2">{label}</dt>
        <dd className="tnum m-0 text-[22px] leading-[1.3] font-extrabold tracking-[-0.01em] text-secondary">{value}</dd>
        {hint && <dd className="m-0 mt-0.5 text-[15px] leading-[1.4] text-ink-2">{hint}</dd>}
      </div>
      {copy && <Button size="sm" variant="outline" aria-label={`${label} хуулах`} onClick={onCopy}>{done ? "Хуулсан" : "Хуулах"}</Button>}
    </div>
  );
}
