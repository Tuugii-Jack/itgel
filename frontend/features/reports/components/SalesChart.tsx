import { useState } from "react";
import { Pressable } from "@/components/ui";
import { dayKey, money } from "@/lib/format";
import type { RevenueReport } from "@/types";
import { chartScale, inUnit } from "../scale";

const HEIGHT = 260;
const Key = ({ color, children }: { color: string; children: string }) => <span className="flex items-center gap-2 text-[15px]"><span aria-hidden className={`size-3.5 rounded-[3px] ${color}`} />{children}</span>;

/** Сар бүрийн зарсан, буцаалт. Сар дээр очих, дарахад дүн нь дээр нь бичигдэнэ. */
export function SalesChart({ series }: { series: RevenueReport["series"] }) {
  const [picked, setPicked] = useState<string | null>(null);
  const max = Math.max(0, ...series.map((row) => Math.max(row.sold, row.returned)));
  // Эхлээд хамгийн их зарсан сар.
  const row = series.find((entry) => entry.month === picked) ?? series.reduce((best, entry) => (entry.sold >= best.sold ? entry : best), series[0]!);
  const { unit, name, ticks, top } = chartScale(max);
  const year = dayKey(new Date()).slice(0, 4);
  const title = (month: string) => `${month.slice(0, 4) === year ? "" : `${month.slice(0, 4)} оны `}${Number(month.slice(5))}-р сар`;
  return (
    <section aria-label="Сарын борлуулалт" className="rounded-[14px] border border-line bg-bg">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-4 pb-1.5 lg:px-6 lg:pt-5">
        <h2 className="m-0 text-[19px] leading-tight font-bold text-secondary lg:text-[20px]">Сарын борлуулалт{max > 0 && `, ${name}`}</h2>
        <div className="flex flex-wrap items-center gap-4"><Key color="bg-primary-dark">Зарсан</Key><Key color="bg-warn">Буцаалт</Key></div>
      </div>
      {max === 0 ? <p className="m-0 px-4 pt-2 pb-6 text-[16px] text-ink-2 lg:px-6">Энэ хугацаанд борлуулалт, буцаалт алга.</p> : <>
        <p aria-live="polite" className="tnum m-0 px-4 text-[16px] text-ink-2 lg:px-6">{title(row.month)}: зарсан <strong className="text-ink">{money(row.sold)}</strong>, буцаалт <strong className="text-ink">{money(row.returned)}</strong></p>
        <div className="pt-7 pr-2.5 pb-4 pl-[46px] lg:pr-6 lg:pb-5 lg:pl-[68px]">
          <div className="relative" style={{ height: HEIGHT }}>
            {ticks.map((tick) => (
              <div key={tick} aria-hidden className={`absolute inset-x-0 border-t ${tick === 0 ? "border-muted" : "border-line"}`} style={{ bottom: (tick * unit / top) * HEIGHT }}>
                <span className="tnum absolute -top-2.5 right-full mr-2 text-[14px] leading-5 text-ink-2">{tick.toLocaleString("en-US")}</span>
              </div>
            ))}
            <div className="absolute inset-0 flex lg:gap-1.5">
              {series.map((entry) => {
                const on = entry.month === row.month;
                const pick = () => setPicked(entry.month);
                const size = (amount: number) => (amount <= 0 ? 0 : Math.max(2, (amount / top) * HEIGHT));
                return (
                  <Pressable key={entry.month} aria-pressed={on} aria-label={`${title(entry.month)}: зарсан ${money(entry.sold)}, буцаалт ${money(entry.returned)}`} onClick={pick} onMouseEnter={pick} onFocus={pick}
                    className={`flex h-full min-w-0 flex-1 items-end justify-center gap-px rounded-t-[8px] lg:gap-0.5 ${on ? "bg-surface-2" : ""}`}>
                    <span className="relative w-[48%] max-w-6 rounded-t-[4px] bg-primary-dark" style={{ height: size(entry.sold) }}>
                      {on && entry.sold > 0 && <span className="tnum absolute bottom-full left-1/2 mb-1 -translate-x-1/2 text-[14px] leading-4 font-bold whitespace-nowrap">{inUnit(entry.sold, unit)}</span>}
                    </span>
                    <span className="w-[22%] max-w-2.5 rounded-t-[4px] bg-warn" style={{ height: size(entry.returned) }} />
                  </Pressable>
                );
              })}
            </div>
          </div>
          <div aria-hidden className="mt-1.5 flex lg:gap-1.5">{series.map((entry) => <span key={entry.month} className="tnum min-w-0 flex-1 text-center text-[14px] text-ink-2">{Number(entry.month.slice(5))}<span className="max-lg:hidden">-р</span></span>)}</div>
        </div>
      </>}
    </section>
  );
}
