import { dayLabel, money } from "@/lib/format";
import type { LeasingPayPlan, LeasingPlanStep } from "@/types";

/** Лизингийн төлөлтийн хуваарь: шимтгэл, дараа нь 2–3 төлөлт. */
export function PaySchedule({ plan, title = "Төлөлтийн хуваарь" }: { plan: LeasingPayPlan; title?: string }) {
  return (
    <section>
      <h2 className="m-0 mb-3 text-[20px] leading-tight font-bold text-secondary lg:text-[22px]">{title}</h2>
      <ol className="tnum m-0 list-none border-b border-line p-0">
        {plan.steps.map((step) => (
          <li key={`${step.kind}-${step.index}`} className="grid grid-cols-[20px_minmax(0,1fr)_auto] items-center gap-3.5 border-t border-line py-[15px]">
            <span aria-hidden className={`slant-mark h-7 w-5 ${MARK[step.status]}`} />
            <span className="min-w-0">
              <span className="block text-[17px] font-semibold">{step.kind === "FEE" ? "Шимтгэл" : `${step.index}-р төлөлт`}</span>
              <span className={`text-[15px] ${TEXT[step.status]}`}>{whenOf(step)}</span>
            </span>
            <strong className="text-[18px]">{money(step.remaining > 0 ? step.remaining : step.amount)}</strong>
          </li>
        ))}
      </ol>
    </section>
  );
}

const MARK = { paid: "bg-primary", due_today: "bg-secondary", overdue: "bg-danger", upcoming: "bg-[#d6d3d1]" };
const TEXT = { paid: "text-ok", due_today: "font-semibold text-warn", overdue: "font-semibold text-danger", upcoming: "text-ink-2" };

/** Төлсөн өдрийг сервер өгдөггүй тул зөвхөн «Төлсөн» гэнэ. */
function whenOf(step: LeasingPlanStep): string {
  if (step.status === "paid") return "Төлсөн";
  if (step.status === "due_today") return "Өнөөдөр";
  if (step.kind === "FEE") return "Одоо төлнө";
  const day = dayLabel(`${step.dueDay}T12:00:00+08:00`);
  const part = step.paidAmount > 0 ? `, ${money(step.paidAmount)} төлсөн` : "";
  if (step.status === "overdue") return `${day}-нд төлөх байсан${part}`;
  return `${day}${step.isLast ? ", бараа ирэх үед" : ""}${part}`;
}
