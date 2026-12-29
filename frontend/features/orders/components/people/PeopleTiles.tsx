import { Pressable } from "@/components/ui";
import type { PeopleTab } from "@/types";
import { PEOPLE_TABS, TAB_LABEL } from "../../lib/people";

/** Гурван үндсэн цэс. Утсанд «Миний захиалга»-ынх шиг тэнцүү нүд: доорх шүүлтийн товчноос ялгарна. Компьютерт таб. */
export function PeopleTiles({ tab, counts, onPick }: { tab: PeopleTab; counts?: Record<PeopleTab, number> | null; onPick: (tab: PeopleTab) => void }) {
  return (
    <nav aria-label="Захиалгын цэс" className="grid grid-cols-3 gap-2 max-lg:mb-3 md:gap-3 lg:flex lg:gap-0.5 lg:border-b lg:border-line lg:px-3">
      {PEOPLE_TABS.map((id) => {
        const on = id === tab;
        return (
          <Pressable
            key={id}
            aria-pressed={on}
            onClick={() => onPick(id)}
            className={`flex min-h-[72px] min-w-0 flex-col-reverse items-center justify-center gap-1 rounded-[14px] border px-1 text-center lg:min-h-[52px] lg:flex-row lg:gap-1.5 lg:rounded-none lg:border-0 lg:bg-transparent lg:px-3
              ${on ? "border-secondary bg-secondary text-white lg:text-ink lg:shadow-[inset_0_-3px_0_var(--color-secondary)]" : "border-line bg-bg text-ink active:bg-primary-soft lg:text-ink-2 lg:hover:text-secondary"}`}
          >
            <span className={`text-[14px] leading-tight sm:text-[15px] lg:font-semibold ${on ? "font-bold" : "font-medium max-lg:text-ink-2"}`}>{TAB_LABEL[id]}</span>
            <span className="tnum text-[22px] leading-none font-extrabold lg:text-[15px] lg:font-semibold">{counts?.[id] ?? "…"}</span>
          </Pressable>
        );
      })}
    </nav>
  );
}
