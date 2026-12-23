"use client";

import Link from "next/link";
import { Button, buttonClass, Empty, LinkPending } from "@/components/ui";
import { BagIcon, RetryIcon } from "@/components/ui/icons";

/** 404: барааны хаяг ч, буруу хаяг ч. */
export function ShopNotFound() {
  return (
    <Empty icon={<BagIcon />} title="Энэ хуудас олдсонгүй">
      <p className="m-0 mb-3 max-w-[380px] text-[18px] leading-[1.5]">Бараа зарагдаж дууссан эсвэл хаяг буруу байна.</p>
      <Link href="/" className={buttonClass({ size: "bar" })}>
        Нүүр хуудас
        <LinkPending />
      </Link>
    </Empty>
  );
}

export function ShopError({ detail, onRetry }: { detail?: string; onRetry: () => unknown }) {
  return (
    <div role="alert">
      <Empty icon={<RetryIcon />} title="Ачаалж чадсангүй">
        <p className="m-0 mb-3 max-w-[380px] text-[18px] leading-[1.5]">
          {detail ?? "Интернэтээ шалгаад дахин оролдоорой."} Сагс, захиалга тань хэвээр байгаа.
        </p>
        <Button size="bar" busyText="Ачаалж байна…" onClick={onRetry}>Дахин оролдох</Button>
      </Empty>
    </div>
  );
}
