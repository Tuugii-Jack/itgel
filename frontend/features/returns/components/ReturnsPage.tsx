"use client";

import { goodsLabel } from "@/lib/orderName";
import { useState, type ReactNode } from "react";
import { Printer } from "lucide-react";
import { DayCards, MonthPicker } from "@/components/admin/DayPick";
import { CallButton, PageHead, Panel } from "@/components/admin/shared";
import { Badge, Button, Confirm, Empty, ErrorNote, IconButton, LinkButton, Pressable, Skeleton, Stale, Tabs } from "@/components/ui";
import { CopyIcon } from "@/components/ui/icons";
import { canViewCustomerBank, isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { ApiError } from "@/lib/api";
import { customerNameLabel, dayLabel, money, phoneLabel } from "@/lib/format";
import { noonOf } from "@/lib/month";
import { selectionValues } from "@/lib/options";
import { DEFAULT_RETURNS_PRINT, printReturns } from "@/lib/printing/printReturns";
import { useToast } from "@/lib/toast";
import { useWide } from "@/lib/useWide";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { ReturnPayout, ReturnsList } from "@/types";
import { useReturns } from "../hooks/useReturns";
import { groupReturns, maskAccount } from "../utils";

const nameOf = (row: ReturnPayout) => customerNameLabel(row.name);

export function ReturnsPage() {
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const showBank = canViewCustomerBank(user?.role);
  const wide = useWide();
  const page = useReturns();
  const { days, today, calendarDays, list, fresh, checked, error } = page;
  const [tabRaw, setTab] = useWorkspaceQuery("tab");
  const goods = tabRaw === "goods";
  const [printing, setPrinting] = useState(false);
  /** Тэмдэглэж байхад өдөр солихгүй: асуулт хаагдчихаад үйлдэл нь үргэлжилнэ. */
  const [paying, setPaying] = useState(false);

  const next = calendarDays?.find((day) => day.date > today)?.date;
  const cards = (calendarDays ?? []).map(({ date, customerCount, qty }) => {
    const waiting = page.left[date];
    const text = customerCount === 0 && qty === 0 ? "Буцаалтгүй" : waiting === 0 ? "Бүгд буцаасан" : waiting ? `${waiting} хүн үлдсэн` : `${customerCount} хүн${date === next ? ", дараагийнх" : `, ${qty} ш`}`;
    const color = waiting === 0 && customerCount > 0 ? "text-ok" : waiting ? "text-warn" : "text-ink-2";
    return { date, label: `${dayLabel(noonOf(date))}, ${text}`, title: <span className="text-[17px] font-bold text-secondary lg:text-[20px]">{wide ? dayLabel(noonOf(date)) : `${Number(date.slice(8))}-нд`}</span>, note: <span className={color}>{text}</span> };
  });
  const all = cards.map((card) => card.date);
  // Нэг өдөр сонгосон бол дарсан нь солино. Хэд хэдэн өдөр үзэж байхад нэмж, хасна.
  const pick = (date: string) => page.setDays(days.length > 1 ? (days.includes(date) ? days.filter((day) => day !== date) : [...days, date]) : [date]);

  const data = list?.data;
  const unpaid = data?.payouts.filter((row) => !row.paid) ?? [];
  const noBank = showBank ? unpaid.filter((row) => !row.bankAccountNumber?.trim()).length : 0;

  return (
    <div>
      <PageHead
        title="Буцаалт"
        hint="Сар бүрийн 10, 20, 30-нд буцаана."
        back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }}
        actions={<>
          <MonthPicker value={page.monthKey} today={today} onChange={page.setMonth} disabled={paying} />
          <Button size="sm" variant={printing ? "primary" : "outline"} aria-expanded={printing} disabled={!fresh || (data!.products.length === 0 && data!.payouts.length === 0)} onClick={() => setPrinting(!printing)}><Printer className="size-[18px]" aria-hidden />Хэвлэх</Button>
        </>}
      />
      {calendarDays ? (
        <div className="mb-3.5 lg:mb-5">
          <DayCards className="grid-cols-3 lg:gap-3" align="left" days={cards} selected={days} onPick={pick} disabled={paying} />
          {all.length > 1 && <LinkButton disabled={paying} className="mt-2 text-[15px]" onClick={() => page.setDays(days.length > 1 ? [days.at(-1)!] : all)}>{days.length > 1 ? "Нэг өдрөөр харах" : `${all.length} өдрийг хамт харах`}</LinkButton>}
        </div>
      ) : !error && <Skeleton className="mb-3.5 h-[104px] rounded-[12px] lg:mb-5" />}
      {printing && fresh && data && <PrintPanel data={data} showBank={showBank} />}
      {error && <div className="mb-3.5"><ErrorNote onRetry={page.retry}>{error}</ErrorNote></div>}

      <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <Tabs className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:px-3" label="Буцаалтын хэсэг" value={goods ? "goods" : ""} onChange={setTab} items={[{ id: "", label: showBank ? "Данс руу буцаах" : "Хэрэглэгч", count: fresh ? (showBank ? unpaid.length : data!.payouts.length) : undefined }, { id: "goods", label: "Буцсан бараа", count: fresh ? data!.summary.qty : undefined }]} />
        <Stale busy={list !== null && !fresh && !error}>
          {!data ? !error && <div aria-hidden className="flex flex-col gap-2.5 lg:gap-0">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[190px] rounded-[14px] lg:m-3 lg:h-[52px]" />)}</div>
            : goods ? <Goods data={data} wide={wide} />
            : data.payouts.length === 0 ? <Empty>Энэ өдөр буцаах хүн алга.</Empty>
            : <>
                <p className="m-0 pb-3 text-[15px] text-ink-2 lg:px-5 lg:py-3">{data.payouts.length} хүн, {data.summary.qty} ш, нийт {money(data.summary.amount)}.{noBank > 0 && <span className="font-semibold text-danger"> {noBank} хүн данс өгөөгүй.</span>}</p>
                <Payouts rows={data.payouts} wide={wide} showBank={showBank} canCheck={canWrite} locked={!fresh || paying} checked={checked} onCheck={page.check} />
                {canWrite && unpaid.length > 0 && <Pay key={`${page.listKey}/${[...checked].join()}`} rows={unpaid.filter((row) => checked.has(row.customerId))} fresh={fresh} onConfirm={page.confirm} onPaying={setPaying} all={wide ? null : <Button size="sm" variant="outline" disabled={!fresh} onClick={() => page.check(new Set(checked.size === unpaid.length ? [] : unpaid.map((row) => row.customerId)))}>{checked.size === unpaid.length ? "Чагтыг арилгах" : "Бүгдийг чагтлах"}</Button>} />}
              </>}
        </Stale>
      </div>
    </div>
  );
}

/** Чагталсан хүмүүсийг «шилжүүлсэн» болгоно. Чагт өөрчлөгдөхөд `key` солигдож асуулт хаагдана. */
function Pay({ rows, fresh, onConfirm, onPaying, all }: { rows: ReturnPayout[]; fresh: boolean; onConfirm: (ids: string[]) => Promise<void>; onPaying: (busy: boolean) => void; all: ReactNode }) {
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const total = rows.reduce((sum, row) => sum + row.amount, 0);
  const pay = async () => {
    setError(null);
    onPaying(true);
    try {
      await onConfirm(rows.map((row) => row.customerId));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Тэмдэглэж чадсангүй.");
    } finally {
      onPaying(false);
    }
  };
  return (
    <div data-bottom-bar className={`z-10 border-line bg-bg p-4 max-lg:mt-3 max-lg:rounded-[14px] max-lg:border lg:border-t lg:bg-surface lg:px-5 ${rows.length > 0 ? "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-0" : ""}`}>
      {asking && rows.length > 0 ? (
        <Confirm question={`${rows.length} хүнд ${money(total)} шилжүүлсэн үү?`} yes="Тийм, шилжүүлсэн" busyText="Тэмдэглэж байна…" onNo={() => setAsking(false)} onYes={pay}>
          {rows.slice(0, 5).map(nameOf).join(", ")}{rows.length > 5 ? ` болон ${rows.length - 5} хүн` : ""}. Систем өөрөө мөнгө шилжүүлэхгүй. Хэрэглэгчид «Буцаалт орсон» гэж харагдана.
        </Confirm>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="tnum min-w-0 flex-1 basis-56 text-[16px]">{rows.length > 0 ? `${rows.length} хүн, ${money(total)} чагталсан.` : "Банкаар шилжүүлсэн хүмүүсээ чагтлаад дарна."}</span>
          {all}
          <Button className="max-lg:w-full" disabled={!fresh || rows.length === 0} onClick={() => setAsking(true)}>Шилжүүлсэн гэж тэмдэглэх</Button>
        </div>
      )}
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </div>
  );
}

function Account({ row }: { row: ReturnPayout }) {
  const toast = useToast();
  const [full, setFull] = useState(false);
  const number = row.bankAccountNumber?.trim();
  if (!number) return <span className="font-semibold text-danger">Данс өгөөгүй</span>;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(number);
      toast.success(`${nameOf(row)}: дансны дугаар хуулагдлаа.`);
    } catch {
      setFull(true);
    }
  };
  return (
    <span className="inline-flex max-w-full items-center gap-2">
      <Pressable aria-label={`${nameOf(row)}, дансыг ${full ? "товчлох" : "бүтнээр харах"}`} onClick={() => setFull(!full)} className="min-h-11 min-w-0 text-left wrap-anywhere">
        <span className="tnum block">{row.bankName?.trim() && `${row.bankName.trim()}, `}<span className="whitespace-nowrap">{full ? number : maskAccount(number)}</span></span>
        {row.bankAccountName?.trim() && <span className="block text-[14px] font-normal text-ink-2">{row.bankAccountName.trim()}</span>}
      </Pressable>
      <IconButton label={`${nameOf(row)}, дансны дугаарыг хуулах`} onClick={copy} className="bg-surface-2 text-secondary"><CopyIcon /></IconButton>
    </span>
  );
}

/** Шилжүүлсний дараа нэмсэн буцаалт: дээрх дүн нь зөвхөн үлдсэн нь. */
const SentBefore = ({ row }: { row: ReturnPayout }) => row.paidAmount > 0 && <span className="tnum block text-[14px] font-normal text-ink-2">Өмнө {money(row.paidAmount)} шилжүүлсэн</span>;

function Payouts({ rows, wide, showBank, canCheck, locked, checked, onCheck }: { rows: ReturnPayout[]; wide: boolean; showBank: boolean; canCheck: boolean; locked: boolean; checked: ReadonlySet<string>; onCheck: (ids: ReadonlySet<string>) => void }) {
  const unpaid = rows.filter((row) => !row.paid);
  const list = [...unpaid, ...rows.filter((row) => row.paid)];
  const toggle = (id: string) => {
    const next = new Set(checked);
    if (!next.delete(id)) next.add(id);
    onCheck(next);
  };
  const box = (row: ReturnPayout, size: string) => canCheck && !row.paid && <input type="checkbox" aria-label={nameOf(row)} checked={checked.has(row.customerId)} disabled={locked} onChange={() => toggle(row.customerId)} className={`${size} shrink-0 cursor-pointer accent-secondary disabled:cursor-default disabled:opacity-40`} />;
  const orders = (row: ReturnPayout) => `${goodsLabel({ items: row.goods.map((name) => ({ name })) })}${row.qty > 0 ? `, ${row.qty} ш` : ""}`;
  if (!wide) {
    return (
      <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{list.map((row) => (
        <li key={row.customerId} className={`flex flex-col rounded-[14px] border bg-bg ${checked.has(row.customerId) ? "border-secondary" : "border-line"}`}>
          <div className="flex flex-1 items-start gap-3 p-3.5">
            {box(row, "size-[26px]")}
            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><div className="text-[17px] leading-[1.3] font-bold wrap-anywhere">{nameOf(row)}</div><div className="tnum mt-0.5 text-[15px] text-ink-2">{phoneLabel(row.phone)}</div></div>
                {!showBank && <CallButton name={row.name} phone={row.phone} />}
              </div>
              <dl className="mt-2.5 mb-0 flex flex-col gap-1.5 text-[15px]">
                {showBank && <div className="flex items-center justify-between gap-3"><dt className="shrink-0 text-ink-2">Данс</dt><dd className="m-0 min-w-0 font-semibold">{<Account row={row} />}</dd></div>}
                <div className="flex justify-between gap-3"><dt className="shrink-0 text-ink-2">Бараа</dt><dd className="tnum m-0 text-right font-semibold wrap-anywhere">{orders(row)}</dd></div>
              </dl>
            </div>
          </div>
          <div className="flex min-h-12 items-center justify-between gap-3 border-t border-line px-3.5 py-2"><strong className="tnum text-[18px]">{money(row.amount)}</strong>{row.paid ? <Badge tone="ok">Орсон</Badge> : <SentBefore row={row} />}</div>
        </li>
      ))}</ul>
    );
  }
  const cell = "border-t border-line p-3 align-middle";
  const head = "p-3 text-left text-[14px] font-semibold text-ink-2";
  return (
    <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.4]">
      <thead><tr className="bg-surface">
        {canCheck && <th className={`${head} w-12 pl-5`}>{unpaid.length > 0 && <input type="checkbox" aria-label="Бүгдийг чагтлах" disabled={locked} checked={checked.size === unpaid.length} onChange={(event) => onCheck(new Set(event.target.checked ? unpaid.map((row) => row.customerId) : []))} className="size-5 cursor-pointer accent-secondary disabled:opacity-40" />}</th>}
        <th className={`${head} ${canCheck ? "" : "pl-5"}`}>Хэрэглэгч</th>{showBank && <th className={head}>Данс</th>}<th className={head}>Захиалга</th><th className={`${head} pr-5 text-right`}>Буцаах дүн</th>
      </tr></thead>
      <tbody>{list.map((row) => (
        <tr key={row.customerId} className={checked.has(row.customerId) ? "bg-primary-soft" : "hover:bg-surface"}>
          {canCheck && <td className={`${cell} pl-5`}>{box(row, "size-5")}</td>}
          <td className={`${cell} ${canCheck ? "" : "pl-5"}`}><span className="block text-[16px] font-bold wrap-anywhere">{nameOf(row)}</span><a href={`tel:${row.phone ?? ""}`} className="tnum text-ink-2 no-underline hover:underline">{phoneLabel(row.phone)}</a></td>
          {showBank && <td className={cell}><Account row={row} /></td>}
          <td className={`${cell} tnum text-ink-2 wrap-anywhere`}>{orders(row)}</td>
          <td className={`${cell} tnum pr-5 text-right text-[16px] font-bold`}>{money(row.amount)}{row.paid ? <span className="ml-3 inline-block align-middle"><Badge tone="ok">Орсон</Badge></span> : <SentBefore row={row} />}</td>
        </tr>
      ))}</tbody>
    </table>
  );
}

function Goods({ data, wide }: { data: ReturnsList; wide: boolean }) {
  const groups = groupReturns(data.products);
  if (groups.length === 0) return <Empty>Энэ өдөр буцсан бараа алга.</Empty>;
  const variants = (group: (typeof groups)[number]) => group.variants.map((row) => `${selectionValues(row.selections, row.size, row.color) || "Сонголтгүй"}: ${row.qty} ш`).join(", ");
  if (!wide) return <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{groups.map((group) => <li key={group.id} className="rounded-[14px] border border-line bg-bg"><div className="p-3.5"><div className="text-[17px] font-bold wrap-anywhere">{group.name}</div><div className="tnum mt-0.5 text-[15px] text-ink-2">{variants(group)}</div></div><div className="tnum flex items-center justify-between border-t border-line px-3.5 py-2.5"><strong className="text-[18px]">{group.qty} ш</strong><span className="text-[16px] font-semibold">{money(group.amount)}</span></div></li>)}</ul>;
  const cell = "border-t border-line p-3 align-middle";
  return (
    <table className="w-full border-separate border-spacing-0 text-[15px] leading-[1.4]">
      <thead><tr className="bg-surface text-left text-[14px] text-ink-2"><th className="p-3 pl-5 font-semibold">Бараа</th><th className="p-3 font-semibold">Дүн</th><th className="p-3 pr-5 text-right font-semibold">Тоо</th></tr></thead>
      <tbody>{groups.map((group) => <tr key={group.id}><td className={`${cell} pl-5`}><span className="block text-[16px] font-bold">{group.name}</span><span className="tnum text-ink-2">{variants(group)}</span></td><td className={`${cell} tnum`}>{money(group.amount)}</td><td className={`${cell} tnum pr-5 text-right text-[16px] font-bold`}>{group.qty} ш</td></tr>)}</tbody>
    </table>
  );
}

function PrintPanel({ data, showBank }: { data: ReturnsList; showBank: boolean }) {
  const [options, setOptions] = useState(DEFAULT_RETURNS_PRINT);
  const box = (key: "products" | "payouts", label: string) => <label className="flex min-h-11 cursor-pointer items-center gap-2.5 text-[16px]"><input type="checkbox" checked={options[key]} onChange={(event) => setOptions({ ...options, [key]: event.target.checked })} className="size-5 accent-secondary" />{label}</label>;
  return (
    <Panel title="Юуг хэвлэх вэ" className="mb-3.5 lg:mb-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 lg:px-6">
        {box("products", "Бараа нэгтгэл")}
        {showBank && box("payouts", "Дансны жагсаалт")}
        <Button size="sm" className="ml-auto" disabled={!options.products && !(showBank && options.payouts)} onClick={() => printReturns(data, { ...options, payouts: showBank && options.payouts })}>Сонгосныг хэвлэх</Button>
      </div>
    </Panel>
  );
}
