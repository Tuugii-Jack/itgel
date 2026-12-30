"use client";

import type { ReactNode } from "react";
import { Button, Empty, ErrorNote, LinkButton, Notice, Skeleton, Stale } from "@/components/ui";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { CargoDay, CargoStage } from "@/types";
import type { DayListState } from "../hooks/useDayList";
import { countText, dayId, dayTitle, isGood, shippedText } from "../lib/cargo";
import { DayRow } from "./parts";

/** Хуудсын анхны хэлбэр: өдрийн хаалттай мөрүүд. */
export const DaysSkeleton = () => <div aria-hidden className="flex flex-col gap-2.5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[106px] rounded-[14px] md:h-[66px]" />)}</div>;

type Goods = { roundId: string; id?: string };
type Days<R extends Goods> = {
  list: DayListState<R>; good: string; empty: ReactNode;
  row: (value: R, id: string, focus: boolean) => ReactNode;
  action?: (day: CargoDay) => ReactNode;
};
export const oneOnly = (title: string) => <div className="mb-3"><Notice title={title} action={<LinkButton onClick={() => updateWorkspaceQuery({ good: null }, true)}>Бүх барааг харах</LinkButton>} /></div>;

/** «Хэвлэх», «Замд», «Ирсэн» гурвын жагсаалт. */
export function CargoDays<R extends Goods>({ stage, ...days }: Days<R> & { stage: CargoStage }) {
  const { list, good } = days, gone = good !== "" && stage !== "arrived" && list.fresh && !list.scope && !list.all.some((one) => isGood(one.id, good));
  return (
    <DayList {...days} title={(day) => dayTitle(stage, day)} sub={(day) => [stage === "transit" && shippedText(day.day), countText(day.goods)].filter(Boolean).join(", ")}
      notice={gone ? <div className="mb-3"><Notice tone="warn" title="Холбоосын бараа энэ хэсэгт алга" action={<LinkButton onClick={() => updateWorkspaceQuery({ good: null }, true)}>Хаах</LinkButton>}>Өөр хэсэгт шилжсэн, эсвэл захиалгагүй болсон байна.</Notice></div> : good !== "" && stage === "arrived" && oneOnly("Нэг барааны ирэлт харагдаж байна")} />
  );
}

/** Өдрөөр бүлэглэсэн, хаалттай жагсаалт: «Ачаа», «Бараагаар». */
export function DayList<R extends Goods>({ list, good, empty, row, action, title, sub, notice }: Days<R> & { title: (day: string | null) => string; sub: (day: CargoDay) => string; notice?: ReactNode }) {
  if (!list.ready) return list.error ? <ErrorNote onRetry={list.load}>{list.error}</ErrorNote> : <DaysSkeleton />;
  return (
    <>
      {list.error && <div className="mb-3"><ErrorNote onRetry={list.load}>{list.error}</ErrorNote></div>}
      {list.goodsError && <div className="mb-3"><ErrorNote onRetry={list.retryGoods}>{list.goodsError}</ErrorNote></div>}
      {notice}
      <Stale busy={!list.fresh && !list.error}>
        {list.days.length === 0 ? <Empty>{list.scope ? <>«{list.scope}» нэртэй бараа алга.<Button size="sm" variant="outline" onClick={() => updateWorkspaceQuery({ q: null }, true)}>Хайлтыг цэвэрлэх</Button></> : empty}</Empty> : (
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {list.days.map((day) => {
              const open = list.isOpen(day), moved = open && day.goods.some((one) => list.goods[one.id]?.row === null && !list.stale(one.id));
              return (
                <DayRow key={dayId(day.day)} title={title(day.day)} sub={sub(day)} images={day.images} open={open} onToggle={() => list.toggle(day)}
                  picked={day.goods.filter((one) => list.picks.has(one.id)).length} total={day.goods.length} locked={!list.fresh} onPick={(on) => list.pick(day.goods, on)} action={action?.(day)}>
                  <ul className="m-0 list-none p-0">
                    {day.goods.map((one) => { const value = list.goods[one.id]; return value?.row ? row(value.row, one.id, good !== "" && isGood(one.id, good)) : value ? null : <li key={one.id} aria-hidden className="border-t border-line p-3"><Skeleton className="h-[58px]" /></li>; })}
                  </ul>
                  {moved && <p className="m-0 flex flex-wrap items-center gap-x-3 border-t border-line px-4 py-3 text-[15px] text-ink-2">Зарим бараа энэ хооронд өөр хэсэгт шилжсэн.<LinkButton onClick={list.load}>Шинэчлэх</LinkButton></p>}
                </DayRow>
              );
            })}
          </ul>
        )}
        {list.more && <div className="flex justify-center pt-4"><Button variant="outline" disabled={!list.fresh} busyText="Ачаалж байна…" onClick={list.loadMore}>Өмнөхийг үзэх</Button></div>}
      </Stale>
    </>
  );
}
