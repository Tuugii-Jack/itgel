import { Panel } from "@/components/admin/shared";
import { dayLabel, daysBetween, money } from "@/lib/format";
import { leasingFeePercentOf, formatLeasingPercent } from "@/lib/leasing";
import { PAY_TEXT } from "@/lib/orderPayLine";
import type { Tone } from "@/components/ui";
import type { LeasingPayPlan, LeasingPlanStep } from "@/types";

const noon = (day: string) => `${day}T12:00:00+08:00`;

function titleOf(step: LeasingPlanStep, feePercent: number): string {
  if (step.kind === "FEE") return feePercent > 0 ? `Шимтгэл ${formatLeasingPercent(feePercent)}%` : "Шимтгэл";
  return step.isLast ? "Сүүлийн төлөлт" : step.index === 1 ? "Эхний төлөлт" : "Дараагийн төлөлт";
}
/** Төлсөн өдрийг сервер шатаар өгдөггүй: хуваарийн өдрийг «төлсөн өдөр» гэж бичихгүй. Гүйлгээний огноо «Түүх»-д бий. */
function whenOf(step: LeasingPlanStep): { text: string; tone: Tone } {
  if (step.status === "paid") return { text: "Төлсөн", tone: "ok" };
  if (step.status === "due_today") return { text: "Өнөөдөр төлөх ёстой", tone: "warn" };
  if (step.status === "overdue") return { text: `${dayLabel(noon(step.dueDay))}, ${-daysBetween(noon(step.dueDay))} хоног хоцорсон`, tone: "danger" };
  return { text: `${dayLabel(noon(step.dueDay))}${step.isLast ? ", бараа ирэхэд" : ""}`, tone: "neutral" };
}

/** Ажилтны төлөлтийн хуваарь: шимтгэл, үндсэн төлбөрийн хуваасан төлөлтүүд. Одоо төлөх шат нь бараан хөх. */
export function LeasingSchedule({ plan, fee, subtotal }: { plan: LeasingPayPlan; fee: number; subtotal: number }) {
  const now = plan.steps.find((step) => step.remaining > 0);
  return (
    <Panel className="px-4 pt-4 pb-1.5 lg:px-6 lg:pt-5 lg:pb-2.5">
      <h2 className="mt-0 mb-3.5 text-[19px] leading-tight font-bold text-secondary lg:text-[20px]">Төлөлтийн хуваарь</h2>
      <ol className="m-0 list-none p-0">
        {plan.steps.map((step) => {
          const when = whenOf(step);
          return (
            <li key={`${step.kind}-${step.index}`} aria-current={step === now ? "step" : undefined} className="tnum flex items-center gap-3 border-t border-line py-[13px]">
              <span aria-hidden className={`slant-mark h-[26px] w-5 shrink-0 ${step.status === "paid" ? "bg-primary" : step === now ? "bg-secondary" : "bg-line"}`} />
              <span className="min-w-0 flex-1">
                <span className="block text-[17px] leading-tight font-semibold">{titleOf(step, leasingFeePercentOf(fee, subtotal))}</span>
                <span className={`mt-0.5 block text-[15px] ${PAY_TEXT[when.tone]}`}>{when.text}</span>
                {step.paidAmount > 0 && step.remaining > 0 && <span className="block text-[15px] text-ink-2">{money(step.paidAmount)} төлсөн, {money(step.remaining)} дутуу</span>}
              </span>
              <strong className="shrink-0 text-[18px] font-bold">{money(step.amount)}</strong>
            </li>
          );
        })}
      </ol>
    </Panel>
  );
}
