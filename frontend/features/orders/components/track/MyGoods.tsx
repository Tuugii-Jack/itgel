"use client";

import Link from "next/link";
import { useState } from "react";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { Badge, Button, buttonClass, Empty, ErrorNote, LinkPending, Pressable, Skeleton, Stale } from "@/components/ui";
import { BagIcon, BoxIcon, NextIcon } from "@/components/ui/icons";
import { api, ApiError } from "@/lib/api";
import { money } from "@/lib/format";
import { selectionValues } from "@/lib/options";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { CustomerGoods, CustomerGoodsPage, GoodsBalance, MyOrder, Store } from "@/types";
import { loadOpenOrders, useGoodsList } from "../../hooks/useGoodsList";
import { balanceText, canPick, deliveryLine, EMPTY_TAB, GOODS_STEPS, GOODS_TABS, goodsLine, goodsTabOf, type GoodsTab } from "../../lib/goods";
import { FulfilmentChooser } from "../FulfilmentChooser";

/** Захиалсан бүх бараа нэг жагсаалтад, шинэ нь дээрээ. Төлөгдөөгүй нь энд биш, сагсанд. */
export function MyGoods() {
  const [state, setState] = useWorkspaceQuery("state");
  const tab = goodsTabOf(state);
  const { list, fresh, error, load, more } = useGoodsList(tab);
  const [choosing, setChoosing] = useState<{ orders: MyOrder[]; only: ReadonlySet<string>; store: Store } | null>(null);
  const [chooseError, setChooseError] = useState<string | null>(null);
  const startChoosing = async () => {
    setChooseError(null);
    try {
      const [orders, store] = await Promise.all([loadOpenOrders(), api.store()]);
      const only = new Set(orders.flatMap((order) => order.items.filter((item) => canPick(order, item)).map((item) => item.id)));
      if (only.size === 0) return void load();
      setChoosing({ orders: orders.filter((order) => order.items.some((item) => only.has(item.id))), only, store });
      window.scrollTo(0, 0);
    } catch (e) {
      setChooseError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  };
  const close = () => { setChoosing(null); window.scrollTo(0, 0); return load(); };
  if (choosing) return <FulfilmentChooser {...choosing} onBack={close} onDone={close} />;

  return (
    <div className="mx-auto w-full max-w-[860px] px-4 pt-[18px] pb-10 lg:px-6 lg:pt-11 lg:pb-20">
      <h1 className="m-0 mb-5 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-secondary lg:mb-7 lg:text-[44px]">Миний захиалга</h1>
      {list && list.arrived.count > 0 && <Arrived arrived={list.arrived} error={chooseError} onChoose={startChoosing} />}
      {list?.balances.map((row) => <Balance key={`${row.orderCode}-${row.kind}`} row={row} />)}
      <Tiles tab={tab} counts={list?.meta.counts} onPick={(next) => setState(next === "all" ? null : next)} />
      {error && <div className="mb-5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      {!list ? !error && <GoodsSkeleton /> : (
        <Stale busy={!fresh && !error}>
          {list.data.length === 0 ? (
            <Empty icon={<BagIcon />}>
              {EMPTY_TAB[list.tab]}
              {list.meta.counts.all === 0 && <Link href="/" className={`${buttonClass({ size: "bar" })} mt-2`}>Бараа үзэх<LinkPending /></Link>}
            </Empty>
          ) : <ul className="m-0 list-none border-b border-line p-0">{list.data.map((row) => <GoodsRow key={row.id} row={row} />)}</ul>}
          {more && <Button full size="bar" variant="outline" className="mt-5" onClick={more} busyText="Ачаалж байна…">Цааш үзэх, {list.meta.total - list.data.length} үлдсэн</Button>}
        </Stale>
      )}
    </div>
  );
}

function Arrived({ arrived, error, onChoose }: { arrived: CustomerGoodsPage["arrived"]; error: string | null; onChoose: () => unknown }) {
  return (
    <section aria-label="Ирсэн бараа" className="mb-3.5 rounded-[18px] bg-ok-bg p-[18px]">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3.5">
        <div className="flex min-w-0 flex-[1_1_260px] items-center gap-3 text-ok">
          <BoxIcon />
          <div className="tnum text-[19px] leading-[1.3] font-bold">{arrived.count} бараа тань ирлээ{arrived.cargo > 0 && <span className="block text-[16px] font-semibold text-ink">карго нийт {money(arrived.cargo)}</span>}</div>
        </div>
        <Button size="bar" onClick={onChoose} busyText="Ачаалж байна…" className="w-full sm:w-auto">Авах аргаа сонгох</Button>
      </div>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </section>
  );
}

function Balance({ row }: { row: GoodsBalance }) {
  const { title, amount } = balanceText(row);
  return (
    <section aria-label={`${title}: ${row.name}`} className="mb-3.5 flex items-center justify-between gap-3 rounded-[18px] bg-warn-bg px-[18px] py-3.5">
      <div className="tnum min-w-0">
        <div className="text-[15px] font-semibold text-warn">{title}</div>
        <div className="text-[20px] leading-tight font-bold">{amount}</div>
        <div className="mt-0.5 text-[15px] wrap-anywhere text-ink-2">{row.name}</div>
      </div>
      <Link href={`/t/${row.orderCode}`} prefetch={false} aria-label={`${row.name}: төлөх`} className={buttonClass({ size: "bar" })}>Төлөх<LinkPending /></Link>
    </section>
  );
}

function Tiles({ tab, counts, onPick }: { tab: GoodsTab; counts?: Record<GoodsTab, number>; onPick: (tab: GoodsTab) => void }) {
  return (
    <div role="group" aria-label="Төлөвөөр шүүх" className="mb-5 grid grid-cols-4 gap-2 lg:gap-3">
      {GOODS_TABS.map(({ key, label }) => {
        const on = key === tab;
        return (
          <Pressable key={key} aria-pressed={on} onClick={() => onPick(key)} className={`flex min-h-[72px] min-w-0 flex-col items-center justify-center gap-0.5 rounded-[14px] border px-1 text-center ${on ? "border-secondary bg-primary-soft text-secondary" : "border-line bg-bg text-ink"}`}>
            <span className="tnum text-[22px] leading-none font-extrabold">{counts ? counts[key] : <span className="text-ink-2">…</span>}</span>
            <span className={`text-[13px] leading-tight sm:text-[15px] ${on ? "font-bold" : "font-medium text-ink-2"}`}>{label}</span>
          </Pressable>
        );
      })}
    </div>
  );
}

function GoodsRow({ row }: { row: CustomerGoods }) {
  const { tone, text } = goodsLine(row), delivery = deliveryLine(row), off = row.state === "CANCELLED";
  return (
    <li className="border-t border-line">
      <Link href={`/t/${row.orderCode}?item=${row.id}`} prefetch={false} className="press relative grid grid-cols-[auto_minmax(0,1fr)_22px] items-center gap-3.5 py-4 text-ink no-underline active:bg-primary-soft">
        <OrderThumb src={row.image} />
        <span className="flex min-w-0 flex-col items-start gap-1">
          <span className={`text-[16px] leading-[1.3] font-semibold wrap-break-word lg:text-[18px] ${off ? "text-ink-2" : ""}`}>{row.name}</span>
          <span className="tnum text-[15px] text-ink-2">{[selectionValues(row.selections, row.size, row.color), `${row.qty} ширхэг`].filter(Boolean).join(", ")}</span>
          {!off && (
            <span role="img" aria-label={`Явц: ${GOODS_STEPS[row.step - 1] ?? "эхлээгүй"}`} className="my-1 flex w-full max-w-[260px] gap-1">
              {GOODS_STEPS.map((step, i) => <span key={step} className={`step-slant h-2 flex-1 ${i < row.step ? "bg-secondary" : "bg-line"}`} />)}
            </span>
          )}
          <Badge tone={tone}>{text}</Badge>
          {delivery && <span className="text-[15px] font-semibold text-secondary">{delivery}</span>}
        </span>
        <span className="text-ink-2"><NextIcon /></span>
        <LinkPending />
      </Link>
    </li>
  );
}

export const GoodsSkeleton = () => (
  <div role="status" aria-label="Захиалга ачаалж байна">
    {[0, 1, 2, 3].map((i) => (
      <div key={i} className="flex gap-3.5 border-t border-line py-4">
        <Skeleton className="size-[72px] shrink-0 lg:size-[84px]" />
        <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-5 w-3/5" /><Skeleton className="h-4 w-2/5" /><Skeleton className="h-2 w-48" /><Skeleton className="h-[26px] w-32" /></div>
      </div>
    ))}
  </div>
);
