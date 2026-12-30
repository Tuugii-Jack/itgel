"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarDays, Download, Printer, Truck } from "lucide-react";
import { RoundBuyers } from "@/components/admin/RoundBuyers";
import { PageHead } from "@/components/admin/shared";
import { Button, ErrorNote, LinkButton, Notice, Tabs } from "@/components/ui";
import { DayList } from "@/features/cargo/components/DayList";
import { Ahead, GoodRow, PeopleToggle, PlaceLink, SelectBar, Variants } from "@/features/cargo/components/parts";
import { useShipFlow, type ShipPlan } from "@/features/cargo/components/useShipFlow";
import { useDayList } from "@/features/cargo/hooks/useDayList";
import { cargoHref, chunksOf, countText, piecesIn } from "@/features/cargo/lib/cargo";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { dayLabel, money } from "@/lib/format";
import { DEFAULT_PRODUCT_PRINT, downloadProductOrdersExcel, printProductOrders, productExcelFilename, roundOrdersToPrintProduct, rowToPrintProduct } from "@/lib/printing/roundPrint";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { OrdersByProductRow, ProductTab, RoundOrders } from "@/types";
import { placeOf, PRODUCT_TABS, productDayTitle, productTabOf } from "../lib/byProduct";
import { blockedText, splitRows } from "../lib/ship";
import { closingText, mapProductOrderExport, productOrderDateFilters } from "../productOrderView";
import { BuyersBelow } from "./BuyersBelow";
import { OrderDetail } from "./OrderDetail";
import { DATE_LABEL, ProductDates } from "./ProductDates";
import { ProductOrderExport, type ExportMode } from "./ProductOrderExport";

const TITLE: Record<ProductTab, string> = { open: "Захиалга авч байгаа бараа", closed: "Хаагдсан бараа" };
const EMPTY: Record<ProductTab, string> = { open: "Захиалга авч байгаа, захиалгатай бараа алга.", closed: "Хаагдсан, захиалгатай бараа алга." };

/** Захиалгыг бараагаар нь: өдрөөр бүлэглэсэн, хэн захиалсан, одоо хаана яваа. */
export function ByProductPage() {
  const [stateRaw] = useWorkspaceQuery("state");
  const [closedRaw] = useWorkspaceQuery("closed");
  const [yearRaw] = useWorkspaceQuery("year");
  const [monthRaw] = useWorkspaceQuery("month");
  const [daysRaw] = useWorkspaceQuery("days");
  const [q] = useWorkspaceQuery("q", "", true);
  const [good] = useWorkspaceQuery("good");
  const [roundId, setRoundId] = useWorkspaceQuery("round");
  const [orderId, setOrderId] = useWorkspaceQuery("order");
  const wanted = productTabOf(stateRaw, closedRaw), visible = !roundId && !orderId;
  const { year, month, days } = useMemo(() => productOrderDateFilters(yearRaw, monthRaw, daysRaw), [yearRaw, monthRaw, daysRaw]);

  const key = JSON.stringify([wanted, year, month, days.join(","), good]);
  const fetchDays = useCallback((query: { q?: string; before?: string }) => {
    const [tab, onYear, onMonth, onDays, one] = JSON.parse(key) as [ProductTab, number | null, number | null, string, string];
    return adminApi.productDays({ tab, year: onYear ?? undefined, month: onMonth ?? undefined, days: onDays || undefined, good: one || undefined, ...query });
  }, [key]);
  const list = useDayList({ key, q, good, visible, openAll: days.length > 0, fetchDays, fetchGoods: adminApi.productGoods });
  /** Холбоосоор нээсэн бараа аль табынх болохыг сервер хэлнэ. */
  const tab = good && list.page ? list.page.tab : wanted;

  const [buyers, setBuyers] = useState<Readonly<Record<string, RoundOrders>>>({});
  const loadBuyers = useCallback(async (id: string) => {
    const data = await adminApi.roundOrders(id);
    setBuyers((all) => ({ ...all, [id]: data }));
  }, []);
  /** Захиалга өөрчлөгдвөл татсан хүмүүс, тоо хуучирна. */
  const reloadLater = useDeferredReload(list.load, visible);
  const changed = () => { setBuyers({}); reloadLater(); };
  const scroll = useRef(0);
  const open = (show: () => void) => { scroll.current = window.scrollY; show(); };
  useEffect(() => { window.scrollTo(0, visible ? scroll.current : 0); }, [visible, roundId, orderId]);

  // Жагсаалт дэлгэрэнгүйн ард хэвээр үлдэнэ: нээсэн өдөр, гүйлгэсэн байрлал буцахад яг байрандаа.
  return (
    <>
      {orderId ? <OrderDetail orderId={orderId} workspace="shop" backLabel={roundId ? "Худалдан авагчид" : "Бараагаар"} onClose={() => setOrderId(null)} onChanged={changed} />
        : roundId && <RoundBuyers roundId={roundId} initial={buyers[roundId]} backLabel="Бараагаар" onClose={() => setRoundId(null)} onOpenOrder={setOrderId} />}
      <div hidden={!visible}>
        <Products list={list} tab={tab} good={good} q={q} dates={{ year, month, days }} buyers={buyers} visible={visible} loadBuyers={loadBuyers}
          onRound={(id) => open(() => setRoundId(id))} onOrder={(id) => open(() => setOrderId(id))} onShipped={() => { setBuyers({}); list.clear(); return list.load(); }} />
      </div>
    </>
  );
}

function Products({ list, tab, good, q, dates: { year, month, days }, buyers, visible, loadBuyers, onRound, onOrder, onShipped }: {
  list: ReturnType<typeof useDayList<OrdersByProductRow, Awaited<ReturnType<typeof adminApi.productDays>>>>; tab: ProductTab; good: string; q: string; dates: { year: number | null; month: number | null; days: number[] };
  buyers: Readonly<Record<string, RoundOrders>>; visible: boolean; loadBuyers: (roundId: string) => Promise<void>; onRound: (roundId: string) => void; onOrder: (orderId: string) => void;
  /** Бараа хэсгээ сольсон: тоо, жагсаалт шинээр. */
  onShipped: () => Promise<void>;
}) {
  const { user } = useAdminSession(), canShip = isFullAdmin(user?.role);
  const [mode, setMode] = useState<ExportMode | null>(null);
  const [options, setOptions] = useState(DEFAULT_PRODUCT_PRINT);
  const [error, setError] = useState<string | null>(null);
  const [dates, setDates] = useState(year !== null);
  /** Хүмүүсийг нь нээсэн бараа. Холбоосоор ирсэн нь нээлттэй эхэлнэ. */
  const [people, setPeople] = useState<Readonly<Record<string, boolean>>>({});
  const flow = useShipFlow({ onChanged: onShipped, onAgain: (plan) => begin(plan.how, plan.rows.map((row) => row.roundId)) });

  /** Тоо нь цаасан дээр гарах агшиндаа шинэ. Дараа нь яг хэвлэсэн тоогоор «Замд» болгох уу гэж асууна. */
  const begin = async (how: ShipPlan["how"], ids: string[]) => {
    setError(null);
    try {
      const goods = (await Promise.all(chunksOf(ids, 80).map((chunk) => adminApi.productGoods(chunk)))).flat();
      if (goods.length === 0) {
        setError("Сонгосон бараа захиалгагүй болсон. Жагсаалтаа шалгана уу.");
        return list.load();
      }
      let rows = goods;
      if (how !== "pick") {
        const products = options.customers ? (await mapProductOrderExport(goods, (row) => adminApi.roundOrders(row.roundId))).map(roundOrdersToPrintProduct) : goods.map(rowToPrintProduct);
        const hint = year === null ? undefined : month === null ? `${year} он` : `${year} оны ${month}-р сар${days.length > 0 ? `ын ${days.join(", ")}` : ""}`;
        if (how === "excel") downloadProductOrdersExcel(products, options, { filename: productExcelFilename(TITLE[tab]) });
        else printProductOrders(products, options, { title: TITLE[tab], hint });
        // Худалдан авагчтай хэвлэхэд тоо нь жагсаалтынхаас шинэ байж болно: цаасан дээрхийг нь авна.
        rows = goods.map((row, i) => ({ ...row, qty: products[i]!.qty, byVariant: products[i]!.byVariant.map((one) => ({ ...one, selections: one.selections ?? {} })) }));
        setMode(null);
      }
      if (!canShip) return;
      const { ready, blocked } = splitRows(rows);
      if (ready.length > 0) flow.start({ how, rows });
      else if (how === "pick") setError(`Замд болгох бараа алга. ${blockedText(blocked).join(". ")}.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : how === "excel" ? "Excel татаж чадсангүй." : how === "print" ? "Хэвлэж чадсангүй." : "Ачаалж чадсангүй.");
    }
  };

  const none = list.chosen.length === 0, filtered = Boolean(q) || year !== null, counts = list.page?.counts;
  // Цаасан дээр жагсаалтын дарааллаараа. Хайлтаар нуугдсан сонголт нь ард нь.
  const chosen = [...list.all.filter((one) => list.picks.has(one.id)).map((one) => one.id), ...list.chosen.filter((one) => !list.all.some((row) => row.id === one.id)).map((one) => one.id)];
  const clear = () => updateWorkspaceQuery({ year: null, month: null, days: null, q: null });
  const toTab = (next: ProductTab) => { setMode(null); setError(null); updateWorkspaceQuery({ state: next === "open" ? null : next, closed: null, year: null, month: null, days: null, good: null }); };
  const exporter = (wanted: ExportMode) => <Button size="bar" variant={wanted === "print" && mode === null ? "primary" : "outline"} aria-expanded={mode === wanted} disabled={none} onClick={() => { setError(null); setMode(mode === wanted ? null : wanted); }} className="max-lg:px-2! lg:px-3.5!">{wanted === "print" ? <Printer className="size-5" aria-hidden /> : <Download className="size-5" aria-hidden />}{wanted === "print" ? "Хэвлэх" : "Excel"}</Button>;

  return (
    <>
      <PageHead title="Бараагаар" hint="Барааны нийт тоо, хэн захиалсан, одоо хаана яваа." back={{ label: "Захиалга", href: "/workspace/shop", phone: true }} />
      <Tabs chips className="mb-2" label="Гаргалтын шүүлт" value={tab} onChange={toTab} items={PRODUCT_TABS.map((item) => ({ ...item, count: good ? undefined : counts?.[item.id] }))} />
      <SelectBar every={list.all.length > 0 && list.all.every((one) => list.picks.has(one.id))} some={!none} locked={!list.fresh || list.all.length === 0} onAll={(on) => list.pick(list.all, on)} onClear={() => { list.clear(); setMode(null); }} q={q} placeholder="Барааны нэр" summary={countText(list.chosen)}>
        <div className="flex gap-2.5 max-lg:grid max-lg:w-full max-lg:grid-cols-2">
          {canShip && tab === "closed" && !none && mode === null && !flow.asking && <Button size="bar" variant="outline" busyText="Ачаалж байна…" onClick={() => begin("pick", chosen)} className="max-lg:col-span-2 max-lg:px-2! lg:px-3.5!"><Truck className="size-5 lg:max-xl:hidden" aria-hidden />Замд болгох</Button>}
          {exporter("excel")}{exporter("print")}
        </div>
      </SelectBar>
      {mode && !none && <Ahead key={mode}><ProductOrderExport mode={mode} options={options} onChange={setOptions} onExport={(wanted) => begin(wanted, chosen)} scopeLabel={`Сонгосон ${countText(list.chosen)} орно.`} /></Ahead>}
      {error && <Ahead className="mb-3.5"><ErrorNote>{error}</ErrorNote></Ahead>}
      {flow.node}
      {!good && (
        <div className="mb-2.5 flex items-center justify-between gap-3">
          <div className="tnum min-w-0 text-[15px] leading-[1.4] text-ink-2">{list.all.length > 0 && <>{list.more ? "Гарсан өдрүүдэд " : ""}{piecesIn(list.all)} ш, барааны дүн {money(list.all.reduce((sum, one) => sum + (one.total ?? 0), 0))}. Орсон төлбөр биш. </>}{filtered && <LinkButton onClick={clear}>Шүүлт цэвэрлэх</LinkButton>}</div>
          <Button size="sm" variant="outline" aria-label={DATE_LABEL[tab]} aria-expanded={dates} className={`shrink-0 ${year !== null ? "border-secondary!" : ""}`} onClick={() => setDates(!dates)}><CalendarDays className="size-5" aria-hidden />Огноо</Button>
        </div>
      )}
      {!good && dates && <ProductDates tab={tab} year={year} month={month} days={days} />}
      <DayList list={list} good={good} title={(day) => productDayTitle(list.page?.tab ?? tab, day)} sub={(day) => countText(day.goods)}
        empty={good ? "Энэ бараанд захиалга алга." : year !== null ? <>Энэ огноонд захиалгатай бараа алга.<Button size="sm" variant="outline" onClick={clear}>Огноог цэвэрлэх</Button></> : EMPTY[tab]}
        notice={good !== "" && <div className="mb-3"><Notice title="Нэг бараа харагдаж байна" action={<LinkButton onClick={() => updateWorkspaceQuery({ good: null, state: tab === "closed" ? "closed" : null }, true)}>Бүх барааг харах</LinkButton>} /></div>}
        row={(row, id, focus) => {
          const place = placeOf(row), shown = people[id] ?? focus;
          return (
            <GoodRow key={id} name={row.name} image={row.image} picked={list.picks.has(id)} locked={!list.fresh} focus={focus} onPick={(on) => list.pick([{ id, qty: row.qty }], on)} onName={() => onRound(id)}
              note={<>{[row.state === "open" && closingText(row, dayLabel), `${row.roundNo}-р гаргалт`, `нэгж ${money(row.sellPrice)}`, `нийт ${money(row.revenue)}`].filter(Boolean).join(", ")}{(row.unpaidQty ?? 0) > 0 && <span className="block">Тоонд ороогүй: {row.unpaidQty} ш төлөөгүй, сагсанд байна.</span>}</>}
              variants={<Variants rows={row.byVariant} />} qty={`${row.qty} ш`} people={<PeopleToggle name={row.name} people={row.customerCount} open={shown} onToggle={() => setPeople((now) => ({ ...now, [id]: !shown }))} />}
              action={place && <span className="md:w-[148px]">{canShip ? <PlaceLink href={cargoHref(place.stage, id)} name={row.name}>{place.text}</PlaceLink> : <span className="tnum text-[16px] font-semibold text-ink-2">{place.text}</span>}</span>}
              below={shown && <BuyersBelow row={row} buyers={buyers[id]} visible={visible} onLoad={loadBuyers} onOrder={onOrder} onAll={() => onRound(id)} />} />
          );
        }} />
    </>
  );
}
