"use client";
import Link from "next/link";
import { useState } from "react";
import { MoreHorizontal } from "lucide-react";
import { ORDER_STATUS_LABEL } from "@/components/admin/shared";
import { Button, buttonClass, Confirm, ErrorNote, IconButton, LinkPending } from "@/components/ui";
import { money } from "@/lib/format";
import type { OrderStatus } from "@/types";

/**
 * Захиалгын урсгал — backend/src/lib/orderStatus.ts-ийн ORDER_FLOW. Гараар хийдэг алхам хоёр л байна: бүтэн төлөгдөөгүй захиалгыг
 * ADMIN «Захиалсан»-д оруулах, ирсэн барааг олгох. Замд, Ирсэн нь ачааны багц, ирэлтийн бүртгэлээс өөрөө гарна.
 */
export const ORDER_FLOW: OrderStatus[] = ["NEW", "CONFIRMED", "IN_BATCH", "IN_TRANSIT", "ARRIVED", "HANDED_OVER"];

const NEXT_LABEL: Partial<Record<OrderStatus, string>> = { CONFIRMED: "Захиалсан болгох", HANDED_OVER: "Олгосон болгох" };

const step = (from: OrderStatus, by: 1 | -1): OrderStatus | null => {
  const at = ORDER_FLOW.indexOf(from);
  return at < 0 ? null : ORDER_FLOW[at + by] ?? null;
};

type Props = {
  /** Бараа, өдөр. */
  name: string;
  status: OrderStatus;
  hasHandedOverItems: boolean;
  disabled: boolean;
  busyKey: string | null;
  onChange: (status: OrderStatus, force?: boolean) => Promise<void>;
  onRevert: () => Promise<void>;
  handoverHref?: string;
  allowHandover?: boolean;
  error?: string;
  /** Төлбөр дутуу гэж сервер татгалзсан: үргэлжлүүлэх эсэхийг хүн шийднэ. */
  shortfall: { status: OrderStatus; missing: number } | null;
  /** Мөнгө нь ороогүй: гол ажил нь төлбөр шалгах, төлөв ахиулах биш. */
  unpaid: boolean;
  /** Зөвхөн ADMIN: бүтэн төлөгдөөгүй захиалгыг «Захиалсан»-д оруулах, эргүүлэх. */
  mayPlace: boolean;
  /** Барааны үнэ бүтэн төлөгдсөн: «Захиалсан»-аас буцахгүй. */
  goodsPaid: boolean;
  onShortfallClose: () => void;
};

/** Толгойн товчнууд. Асуулт, алдаа нь `StatusQuestions`-оор толгойн доор бүтэн өргөнөөр гарна. */
export function useStatusActions(props: Props) {
  const { name, status, hasHandedOverItems, disabled, busyKey, onChange, onRevert, handoverHref, allowHandover = true, error, shortfall, unpaid, mayPlace, goodsPaid, onShortfallClose } = props;
  const [ask, setAsk] = useState<"cancel" | "revert" | null>(null);
  const [more, setMore] = useState(false);
  const proposed = step(status, 1);
  const next = proposed === "HANDED_OVER" ? (allowHandover ? proposed : null) : proposed === "CONFIRMED" && (mayPlace || goodsPaid) ? proposed : null;
  const previous = step(status, -1);
  const canCancel = status !== "CANCELLED" && status !== "HANDED_OVER" && !hasHandedOverItems;
  const canRevert = status === "CONFIRMED" ? mayPlace && !goodsPaid : status === "ARRIVED" || status === "HANDED_OVER" || status === "CANCELLED";
  const revertLabel = status === "CANCELLED" ? "Цуцлалтыг буцаах" : status === "ARRIVED" ? "Ирэлтийг буцаах" : `«${previous ? ORDER_STATUS_LABEL[previous] : ""}» руу буцаах`;

  const buttons = (
    <>
      {next === "HANDED_OVER" && handoverHref
        ? <Link href={handoverHref} prefetch={false} className={`${buttonClass({ size: "sm" })} max-lg:order-first`}>Олголт нээх<LinkPending /></Link>
        : next && <Button size="sm" variant={unpaid ? "soft" : "primary"} className="max-lg:order-first" disabled={disabled} loading={busyKey === `status:${next}`} busyText="Хадгалж байна…" onClick={() => onChange(next)}>{NEXT_LABEL[next]}</Button>}
      {(canCancel || canRevert) && <IconButton label="Бусад үйлдэл" aria-expanded={more} onClick={() => setMore(!more)} className="border border-[#d6d3d1] bg-bg"><MoreHorizontal className="size-5" aria-hidden /></IconButton>}
    </>
  );
  const questions = (
    <div className="mb-4 flex flex-col gap-3 empty:hidden">
      {more && !ask && (
        <div className="flex flex-wrap gap-2">
          {canRevert && <Button size="sm" variant="outline" disabled={disabled} onClick={() => setAsk("revert")}>{revertLabel}</Button>}
          {canCancel && <Button size="sm" variant="danger" disabled={disabled} onClick={() => setAsk("cancel")}>Захиалга цуцлах</Button>}
        </div>
      )}
      {ask === "cancel" && (
        <Confirm question={`«${name}» захиалгыг цуцлах уу?`} yes="Тийм, цуцлах" busyText="Цуцалж байна…" danger onNo={() => setAsk(null)} onYes={async () => { await onChange("CANCELLED"); setAsk(null); setMore(false); }}>
          Нээлттэй QPay нэхэмжлэл хаагдаж, бэлэн барааны үлдэгдэл буцна. Төлсөн мөнгө өөрөө буцахгүй, тусад нь бүртгэнэ.
        </Confirm>
      )}
      {ask === "revert" && (
        <Confirm question={`${revertLabel} уу?`} yes="Тийм, буцаах" busyText="Буцааж байна…" onNo={() => setAsk(null)} onYes={async () => { await onRevert(); setAsk(null); setMore(false); }}>
          {status === "CANCELLED" ? "Захиалга цуцлахаас өмнөх төлөвтөө орж, бэлэн барааны үлдэгдэл дахин хасагдана." : status === "ARRIVED" ? "Аваагүй барааны ирсэн тоо арилна." : status === "CONFIRMED" ? "Бараа хэрэглэгчийн сагс руу буцна. Төлбөр өөрчлөгдөхгүй." : "Төлөв нэг алхам буцна. Төлбөр өөрчлөгдөхгүй."}
        </Confirm>
      )}
      {shortfall && (
        <Confirm question={`${money(shortfall.missing)} дутуу байна`} yes="Дутуу ч захиалах" no="Болих" busyText="Хадгалж байна…" onNo={onShortfallClose} onYes={() => onChange(shortfall.status, true)}>
          Эхлээд QPay төлбөрийг шалгаарай. Үргэлжлүүлбэл үлдэгдэлтэйгээр «{ORDER_STATUS_LABEL[shortfall.status]}» болж, нийлүүлэгч рүү захиалах тоонд орно. Бүрэн төлөх хүртэл барааг олгохгүй.
        </Confirm>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
  return { buttons, questions };
}
