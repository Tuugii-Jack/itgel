"use client";

import { Qr } from "@/components/Qr";

/** Олголтын QR — QPay төлбөрийн QR-аас нэр, байрлалаар ялгаатай. Нэвтрэх эрх биш. */
export function PickupQrCard({ value, code }: { value: string; code: string }) {
  return (
    <section className="flex flex-wrap items-center justify-center gap-5 rounded-[20px] border-2 border-secondary bg-bg p-5">
      <Qr value={value} size={168} />
      <div className="min-w-0 flex-[1_1_240px]">
        <h2 className="m-0 text-[20px] leading-tight font-bold text-secondary">Олголтын QR</h2>
        <div className="tnum mt-1 text-[24px] font-extrabold tracking-[0.02em]">{code}</div>
        <p className="mt-2 mb-0 text-[16px] leading-[1.5] text-ink-2">Дэлгүүрийн ажилтанд уншуулна. Төлбөр төлөх QR биш.</p>
      </div>
    </section>
  );
}
