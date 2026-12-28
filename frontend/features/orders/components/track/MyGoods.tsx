"use client";

import Link from "next/link";
import { useState } from "react";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { Badge, Button, buttonClass, Empty, ErrorNote, LinkPending, Skeleton } from "@/components/ui";
import { BagIcon, NextIcon } from "@/components/ui/icons";
import { dayLabel, money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { useMyGoods } from "../../hooks/useMyGoods";
import { billLabel, canPick, GOODS_SECTIONS, goodsSections, goodsState, payNow, type GoodsKey, type GoodsRow } from "../../lib/goods";
import { FulfilmentChooser } from "../FulfilmentChooser";

const TITLE = "m-0 text-[20px] leading-tight font-bold text-secondary lg:text-[24px]";

/** Бараа бүр тусдаа мөр, байдлаараа хэсэгт. Төлбөр нь захиалгаараа. `choosing` — авах аргаа сонгож байгаа алхам. */
export function MyGoods({ choosing, onChoosing }: { choosing: boolean; onChoosing: (on: boolean) => void }) {
  const { list, store, error, load, more } = useMyGoods();
  /** Ихэнх хүн бүгдийг нь зэрэг авна: ирсэн бараа сонгогдсон ирнэ. */
  const [unpicked, setUnpicked] = useState<ReadonlySet<string>>(new Set());
  const orders = list?.orders ?? [], sections = goodsSections(orders);
  const picked = new Set(sections.ready.filter((row) => canPick(row) && !unpicked.has(row.item.id)).map((row) => row.item.id));
  const pick = (id: string, on: boolean) => setUnpicked((before) => { const next = new Set(before); if (on) next.delete(id); else next.add(id); return next; });

  if (choosing && store && list) {
    return (
      <FulfilmentChooser
        orders={orders.filter((order) => order.items.some((item) => picked.has(item.id)))}
        only={picked}
        store={store}
        onBack={() => { onChoosing(false); void load(); }}
        onDone={() => { onChoosing(false); window.scrollTo(0, 0); return load(); }}
      />
    );
  }

  // Нэг захиалга хэд хэдэн хэсэгт байвал төлбөр нь эхнийхэд нь л гарна.
  const billed = new Set<string>();
  const billOf = (key: GoodsKey, rows: GoodsRow[], i: number): number => {
    const { order } = rows[i]!;
    if (!(key === "pay" || key === "ready" || key === "delivering") || rows[i + 1]?.order === order || billed.has(order.code)) return 0;
    billed.add(order.code);
    return payNow(order);
  };
  return (
    <div className="mx-auto w-full max-w-[860px] px-4 pt-[18px] lg:px-6 lg:pt-11">
      <h1 className="m-0 mb-6 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-secondary lg:mb-8 lg:text-[44px]">Миний захиалга</h1>
      {error && <div className="mb-6"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      {!list && !error && <GoodsSkeleton />}
      {list && orders.length === 0 && (
        <Empty icon={<BagIcon />}>
          Одоогоор захиалга алга.
          <Link href="/" className={`${buttonClass({ size: "bar" })} mt-2`}>Бараа үзэх<LinkPending /></Link>
        </Empty>
      )}
      <div className="flex flex-col gap-9">
        {GOODS_SECTIONS.map(({ key, title }) => {
          const rows = sections[key];
          if (rows.length === 0) return null;
          return (
            <section key={key} aria-label={title}>
              <h2 className={`${TITLE} tnum mb-3`}>{title} <span className="font-medium text-ink-2">{rows.length}</span></h2>
              {key === "ready" && store && store.storageFeePerDay > 0 && <p className="tnum -mt-1 mb-3 text-[15px] text-ink-2">Ирсэн өдрөөс {store.storageFreeDays} хоног үнэгүй хадгална.</p>}
              <ul className="m-0 list-none border-b border-line p-0">
                {rows.map((row, i) => {
                  const bill = billOf(key, rows, i), name = [row.item.name, selectionValues(row.item.selections, row.item.size, row.item.color)].filter(Boolean).join(", ");
                  return (
                    <li key={`${row.item.id}-${row.delivery ?? ""}`} className="border-t border-line">
                      <div className="flex items-center gap-3">
                        {key === "ready" && canPick(row) && (
                          <label className="-ml-2 flex min-h-16 shrink-0 cursor-pointer items-center self-stretch pl-2">
                            <input type="checkbox" aria-label={`${name}: сонгох`} className="m-0 size-7 accent-secondary" checked={picked.has(row.item.id)} onChange={(event) => pick(row.item.id, event.target.checked)} />
                          </label>
                        )}
                        <GoodsLink section={key} row={row} />
                      </div>
                      {bill > 0 && (
                        <div className="mb-4 flex items-center justify-between gap-3 rounded-[14px] bg-warn-bg px-4 py-2.5">
                          <span className="tnum min-w-0 text-[15px] wrap-anywhere text-warn">{billLabel(row.order)} <strong className="block text-[18px]">{money(bill)}</strong></span>
                          <Link href={`/t/${row.order.code}`} prefetch={false} aria-label={`${billLabel(row.order)}: төлөх`} className={buttonClass({ size: "sm" })}>Төлөх<LinkPending /></Link>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
              {key === "ready" && rows.some(canPick) && (
                <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 bg-bg py-3 md:bottom-0">
                  <Button full size="lg" disabled={picked.size === 0 || !store} onClick={() => { onChoosing(true); window.scrollTo(0, 0); }}>Авах аргаа сонгох ({picked.size})</Button>
                </div>
              )}
            </section>
          );
        })}
        {more && <Button full size="bar" variant="outline" onClick={more} busyText="Ачаалж байна…">Өмнөх захиалгуудыг үзэх</Button>}
      </div>
    </div>
  );
}

function GoodsLink({ section, row }: { section: GoodsKey; row: GoodsRow }) {
  const { order, item, qty } = row, state = goodsState(section, row), off = section === "cancelled";
  const count = qty < item.qty ? `${item.qty} ширхгээс ${qty}` : `${qty} ширхэг`;
  return (
    <Link href={`/t/${order.code}`} prefetch={false} className="press relative grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_22px] items-center gap-3.5 py-4 text-ink no-underline active:bg-primary-soft">
      <OrderThumb src={item.image} />
      <span className="flex min-w-0 flex-col items-start gap-1">
        <span className={`text-[16px] leading-[1.3] font-semibold wrap-break-word lg:text-[18px] ${off ? "text-ink-2" : ""}`}>{item.name}</span>
        <span className="tnum text-[15px] text-ink-2">{[selectionValues(item.selections, item.size, item.color), count].filter(Boolean).join(", ")}</span>
        <span className="tnum text-[14px] text-ink-2">{dayLabel(order.createdAt)}-нд захиалсан</span>
        {/* Урт шалтгаан тасрахгүй: тэмдэгт биш, бичвэрээр. */}
        {state.tone === "warn" && section === "ready" ? <span className="tnum text-[15px] leading-[1.4] font-semibold text-warn">{state.text}</span> : <Badge tone={state.tone}>{state.text}</Badge>}
      </span>
      <span className="text-ink-2"><NextIcon /></span>
      <LinkPending />
    </Link>
  );
}

export const GoodsSkeleton = () => (
  <div role="status" aria-label="Захиалга ачаалж байна">
    <Skeleton className="mb-4 h-6 w-36" />
    {[0, 1, 2].map((i) => (
      <div key={i} className="flex gap-3.5 border-t border-line py-4">
        <Skeleton className="size-[72px] shrink-0 lg:size-[84px]" />
        <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-5 w-3/5" /><Skeleton className="h-4 w-2/5" /><Skeleton className="h-[26px] w-32" /></div>
      </div>
    ))}
  </div>
);
