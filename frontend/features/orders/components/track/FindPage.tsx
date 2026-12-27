"use client";

import Link from "next/link";
import { useRef, useState, useSyncExternalStore } from "react";
import { Button, buttonClass, LinkPending, Skeleton } from "@/components/ui";
import { readSession } from "@/lib/api";
import { isNamed, useSession } from "@/lib/session";
import { useNavigate } from "@/lib/useNavigate";
import { cleanOrderCode, isOrderCode } from "../../lib/orderCode";
import { GoodsSkeleton, MyGoods } from "./MyGoods";

/** «PH-»-ийн дундуур дарсан ч бичвэр төгсгөлөөс нь үргэлжилнэ. */
const toEnd = ({ currentTarget: field }: { currentTarget: HTMLInputElement }) => {
  requestAnimationFrame(() => {
    if (field.value === "PH-") field.setSelectionRange(3, 3);
  });
};

const nothing = () => () => undefined;

/**
 * Доод цэсний «Захиалга». Нэвтэрсэн хүнд өөрийнх нь бараа, доор нь кодоор хайх хэсэг; нэвтрээгүй хүнд зөвхөн хайлт.
 * Хайлтын талбар аль ч үед нэг байрандаа: сесс ирэх хооронд бичсэн код алга болохгүй.
 */
export function FindPage() {
  const { me, loading, failed } = useSession();
  const mine = isNamed(me);
  /** Энэ хөтөч нэвтэрсэн тэмдэгтэй: сесс ирэх хооронд зочны хуудас анивчихгүй. */
  const marked = useSyncExternalStore(nothing, () => Boolean(readSession("customer")), () => false);
  const waiting = !mine && loading && marked;
  const [choosing, setChoosing] = useState(false);
  return (
    <>
      {mine ? <MyGoods key={me.id} choosing={choosing} onChoosing={setChoosing} /> : waiting && <div className="mx-auto w-full max-w-[860px] px-4 pt-[18px] lg:px-6 lg:pt-11"><Skeleton className="mb-7 h-9 w-56 lg:h-12" /><GoodsSkeleton /></div>}
      <div className={mine || waiting ? `mx-auto w-full max-w-[860px] px-4 pt-12 pb-10 lg:px-6 lg:pb-20 ${choosing ? "hidden" : ""}` : "mx-auto w-full max-w-[520px] px-4 pt-[18px] pb-10 lg:px-0 lg:pt-11 lg:pb-20"}>
        {mine || waiting ? <h2 className="m-0 text-[20px] leading-tight font-bold text-secondary lg:text-[24px]">Кодоор хайх</h2> : <h1 className="m-0 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-secondary lg:text-[44px]">Захиалга хянах</h1>}
        <p className="mt-2 mb-6 text-[17px] text-ink-2">SMS-ээр ирсэн кодоо бичнэ үү.</p>
        <CodeSearch />
        {!mine && !waiting && (
          <div className="mt-7 border-t border-line pt-6">
            <p className="mt-0 mb-3 text-[16px] leading-[1.5]">{failed ? "Захиалгын жагсаалтыг ачаалж чадсангүй. Дахин оролдож байна." : "Кодоо олохгүй байвал утсаараа нэвтэрч бүх захиалгаа харна."}</p>
            {!failed && <Link href="/profile?next=%2Ft" className={buttonClass({ variant: "outline", size: "bar", full: true })}>Утсаараа нэвтрэх<LinkPending /></Link>}
          </div>
        )}
      </div>
    </>
  );
}

function CodeSearch() {
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  /** Удирдлагагүй талбар: хуудас JS-ээс өмнө харагддаг тул удаан утсан дээр түрүүлж бичсэн код алга болохгүй. */
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const find = async (): Promise<void> => {
    const code = cleanOrderCode(input.current?.value ?? "");
    if (!isOrderCode(code)) {
      setError("Код PH- гээд 6 тэмдэгттэй байна. SMS-ээ шалгана уу.");
      return;
    }
    await navigate(`/t/${code}`);
  };

  return (
    <>
      {/* <form> биш: JS ачаалахаас өмнө Enter дарвал хөтөч хуудсыг дахин ачаалж, бичсэн код алга болно. */}
      <div role="search" className="flex flex-col gap-3">
        <label htmlFor="order-code" className="text-[16px] font-semibold">Захиалгын код</label>
        <input
          id="order-code"
          ref={input}
          defaultValue="PH-"
          onFocus={toEnd}
          onClick={toEnd}
          onChange={(event) => {
            event.target.value = cleanOrderCode(event.target.value);
            setError(null);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") button.current?.click();
          }}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="search"
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? "order-code-error" : undefined}
          className="tnum h-16 w-full rounded-[12px] border-2 border-muted bg-bg px-4 text-[26px] font-bold tracking-[0.02em]"
        />
        {error && <p id="order-code-error" role="alert" className="m-0 text-[15px] text-danger">{error}</p>}
        <Button ref={button} full size="lg" onClick={find} busyText="Хайж байна…">Хайх</Button>
      </div>
    </>
  );
}
