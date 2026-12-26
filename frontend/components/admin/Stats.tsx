import type { ReactNode } from "react";
import type { Tone } from "@/components/ui";
import { PAY_TEXT } from "@/lib/orderPayLine";

export type Stat = { label: string; value: ReactNode; tone?: Tone; note?: ReactNode };

/** Хуудасны дээд талын тоонууд: нэг хэсэгт зэрэгцэнэ, утсанд хоёр багана. */
export function Stats({ items, label, className = "" }: { items: Stat[]; label: string; className?: string }) {
  return (
    <section aria-label={label} className={`rounded-[14px] border border-line bg-bg p-4 lg:px-6 lg:py-[18px] ${className}`}>
      <dl className="m-0 grid grid-cols-[repeat(auto-fit,minmax(min(100%,135px),1fr))] gap-x-4 gap-y-3.5 lg:flex lg:flex-wrap lg:gap-x-[52px]">
        {items.map((item) => (
          <div key={item.label} className="min-w-0">
            <dt className="text-[15px] text-ink-2">{item.label}</dt>
            <dd className={`tnum m-0 text-[21px] leading-tight font-extrabold tracking-[-0.02em] lg:text-[26px] ${item.tone ? PAY_TEXT[item.tone] : "text-ink"}`}>{item.value}</dd>
            {item.note && <dd className="tnum m-0 mt-0.5 text-[14px] text-ink-2">{item.note}</dd>}
          </div>
        ))}
      </dl>
    </section>
  );
}
