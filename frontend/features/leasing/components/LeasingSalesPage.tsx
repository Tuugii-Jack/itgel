"use client";

import Link from "next/link";
import { Download, RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { PageHead, Pager } from "@/components/admin/shared";
import { Stats, type Stat } from "@/components/admin/Stats";
import { Button, Empty, ErrorNote, Field, Input, LinkPending, Select, Skeleton, Stale } from "@/components/ui";
import { isOwner } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { leasingApi } from "@/lib/api";
import { customerNameLabel, dayLabel, money, num, phoneLabel } from "@/lib/format";
import { PAY_TEXT } from "@/lib/orderPayLine";
import { downloadReportCsv } from "@/lib/reportCsv";
import { useKeyed } from "@/lib/useKeyed";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { Tone } from "@/components/ui";

type Sales = Awaited<ReturnType<typeof leasingApi.readySales>>;
type Sale = Sales["rows"][number];
const PAGE_SIZE = 50;
const fetchSales = (key: string) => leasingApi.readySales({ ...(JSON.parse(key) as { from?: string; to?: string; status?: string; page: number }), pageSize: PAGE_SIZE });
const fetchStock = () => leasingApi.readyStock();
/** Шүүлт солигдоход эхний хуудаснаас. */
const filter = (key: string) => (value: string) => updateWorkspaceQuery({ [key]: value || null, page: null });

export function LeasingSalesPage() {
  const { user } = useAdminSession();
  const [from] = useWorkspaceQuery("from");
  const [to] = useWorkspaceQuery("to");
  const [status] = useWorkspaceQuery("status");
  const [pageRaw, setPage] = useWorkspaceQuery("page", "1");
  const page = Math.max(1, Number.isSafeInteger(Number(pageRaw)) ? Number(pageRaw) : 1);
  const { data, fresh, error, reload } = useKeyed(JSON.stringify({ from: from || undefined, to: to || undefined, status: status || undefined, page }), fetchSales);
  const stock = useKeyed("stock", fetchStock);
  const wide = useWide();
  const rows = data?.rows ?? [];
  const pages = Number(data?.meta?.pages ?? 1);

  const csv = () => downloadReportCsv(`leasing-sales-page-${page}.csv`, ["Код", "Хэрэглэгч", "Орсон", "Буцаасан", "Үлдэгдэл", "Төлөв"], rows.map((row) => [row.code, row.customer.name, row.paidAmount, row.refundedAmount, row.dueAmount, row.status]));

  return (
    <div>
      <PageHead
        title="Борлуулалт"
        hint={<span className="block max-w-[640px]">{isOwner(user?.role) ? "Бүх эзний бэлэн барааны борлуулалт. Орлого давхар тооцогдохгүй." : "Зөвхөн лизингийн өөрийн бэлэн барааны борлуулалт. Холимог захиалгаас хуваарилсан дүн баталгаажсан орлого биш."}</span>}
        back={{ label: "Цэс", href: "/workspace/leasing/menu", phone: true }}
        actions={<>
          <Button size="sm" variant="outline" onClick={() => Promise.all([reload(), stock.reload()])}><RefreshCw className="size-[18px]" aria-hidden />Шинэчлэх</Button>
          <Button size="sm" variant="outline" disabled={!fresh || rows.length === 0} onClick={csv}><Download className="size-[18px]" aria-hidden />{pages > 1 ? "Энэ хуудсыг CSV татах" : "CSV татах"}</Button>
        </>}
      />
      <div className="flex flex-col gap-3.5 lg:gap-5">
        {data ? <Stale busy={!fresh && !error}><Stats label="Нийлбэр" items={totalsOf(data.totals)} /></Stale> : !error && <Skeleton className="h-[148px] rounded-[14px] lg:h-[96px]" />}
        <section aria-label="Шүүлт" className="rounded-[14px] border border-line bg-bg p-4 lg:px-6 lg:pt-5 lg:pb-[22px]">
          <div className="grid gap-[18px] md:grid-cols-3">
            <Field label="Эхлэх өдөр"><Input type="date" value={from} onChange={filter("from")} /></Field>
            <Field label="Дуусах өдөр"><Input type="date" value={to} onChange={filter("to")} /></Field>
            <Field label="Төлөв">
              <Select value={status} onChange={filter("status")}>
                <option value="">Бүгд</option><option value="NEW">Шинэ</option><option value="CONFIRMED">Баталгаажсан</option><option value="CANCELLED">Цуцлагдсан</option><option value="HANDED_OVER">Хүлээлгэсэн</option>
              </Select>
            </Field>
          </div>
          {from && to && from > to && <p className="mt-3 mb-0 text-[15px] font-semibold text-warn">Дуусах өдөр эхлэх өдрөөс өмнө байна.</p>}
          {stock.data && <p className="tnum mt-3.5 mb-0 text-[15px] text-ink-2">Бэлэн барааны үлдэгдэл: гарт {num(stock.data.onHand)}, түр нөөцөд {num(stock.data.reserved)}, зарах боломжтой <strong className="font-semibold text-ok">{num(stock.data.available)}</strong>.</p>}
        </section>
        {error && <ErrorNote onRetry={reload}>{error}</ErrorNote>}
        <Stale busy={data !== null && !fresh && !error}>
          {!data ? !error && <Skeleton className="h-[320px] rounded-[14px]" />
            : rows.length === 0 ? <Empty>Энэ шүүлтээр борлуулалт алга.</Empty>
            : wide ? <SalesTable rows={rows} /> : <SalesCards rows={rows} />}
        </Stale>
        <Pager page={page} pages={pages} busy={!fresh} onPage={(next) => setPage(String(next))} />
      </div>
    </div>
  );
}

function totalsOf(totals: Sales["totals"]): Stat[] {
  const items: Stat[] = [
    { label: "Орсон", value: money(totals.received) },
    { label: "Буцаасан", value: money(totals.refunded), tone: totals.refunded > 0 ? "danger" : undefined },
    { label: "Цэвэр", value: money(totals.net), tone: "ok" },
    totals.receivable < 0 ? { label: "Илүү төлсөн", value: money(-totals.receivable), tone: "info" } : { label: "Авах үлдэгдэл", value: money(totals.receivable), tone: totals.receivable > 0 ? "warn" : undefined },
  ];
  // Холимог захиалгын аль эзнийх нь тодорхойгүй мөнгө: байгаа үед л.
  if (totals.unallocatedPaid || totals.unallocatedRefunded) items.push({ label: "Хуваарилаагүй төлбөр", value: money(totals.unallocatedPaid ?? 0) }, { label: "Хуваарилаагүй буцаалт", value: money(totals.unallocatedRefunded ?? 0) });
  return items;
}

const totalOf = (row: Sale) => row.items.reduce((sum, item) => sum + (item.cancelled ? 0 : item.total), 0);

function stateOf(row: Sale): { label: string; tone: Tone } {
  if (row.refundedAmount > 0 && row.refundedAmount >= row.paidAmount) return { label: "Буцаасан", tone: "danger" };
  if (row.dueAmount < 0) return { label: `Илүү төлсөн, ${money(-row.dueAmount)}`, tone: "info" };
  return row.dueAmount > 0 ? { label: `${money(row.dueAmount)} дутуу`, tone: "warn" } : { label: "Төлсөн", tone: "ok" };
}

function Amount({ row, className = "" }: { row: Sale; className?: string }) {
  const state = stateOf(row), total = totalOf(row);
  const notes = [
    row.paidAmount > 0 && row.paidAmount !== total && `Орсон ${money(row.paidAmount)}`,
    row.refundedAmount > 0 && row.refundedAmount !== total && `буцаасан ${money(row.refundedAmount)}`,
    row.attributedMoney && row.unallocatedPaid > 0 && `хуваарилаагүй ${money(row.unallocatedPaid)}`,
  ].filter(Boolean).join(", ");
  return (
    <span className={`tnum block ${className}`}>
      <strong className="block text-[16px] font-bold max-lg:text-[18px]">{money(total)}</strong>
      <span className={`block text-[14px] font-semibold ${PAY_TEXT[state.tone]}`}>{state.label}</span>
      {notes && <span className="block text-[14px] text-ink-2 first-letter:uppercase">{notes}</span>}
    </span>
  );
}

const Goods = ({ row }: { row: Sale }) => <>
  {row.items.map((item) => <span key={item.id} className={`tnum block wrap-anywhere ${item.cancelled ? "text-ink-2 line-through" : ""}`}>{item.name}, {item.qty} ш</span>)}
  {row.sourceTransfer && <span className="tnum block text-[14px] font-normal text-ink-2">Лизингээс шилжсэн, өмнөх төлбөр {money(row.sourceTransfer.paidKeptAmount)}</span>}
</>;

const OrderLink = ({ row, className, children }: { row: Sale; className: string; children: ReactNode }) => <Link href={`/workspace/leasing?order=${encodeURIComponent(row.id)}`} prefetch={false} className={`relative text-ink no-underline ${className}`}>{children}<LinkPending /></Link>;

function SalesTable({ rows }: { rows: Sale[] }) {
  const cell = "border-t border-line px-3 py-[11px] align-middle";
  const head = "bg-surface px-3 py-[11px] text-left text-[14px] font-semibold text-ink-2";
  return (
    <div className="overflow-clip rounded-[14px] border border-line bg-bg">
      <table className="w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
        <thead><tr><th className={`${head} w-[26%] pl-5`}>Захиалга</th><th className={`${head} w-[15%]`}>Огноо</th><th className={head}>Бараа</th><th className={`${head} w-[25%] pr-5 text-right!`}>Дүн</th></tr></thead>
        <tbody>{rows.map((row) => (
          <tr key={row.id} className="hover:bg-surface">
            <td className={`${cell} pl-5`}><OrderLink row={row} className="tnum font-bold hover:underline">{row.code}</OrderLink><span className="block text-[15px] wrap-anywhere text-ink-2">{customerNameLabel(row.customer.name)}</span><span className="tnum block text-[14px] text-ink-2">{phoneLabel(row.customer.phone)}</span></td>
            <td className={`${cell} tnum`}>{dayLabel(row.createdAt)}</td>
            <td className={cell}><Goods row={row} /></td>
            <td className={`${cell} pr-5`}><Amount row={row} className="text-right" /></td>
          </tr>
        ))}</tbody>
      </table>
    </div>
  );
}

function SalesCards({ rows }: { rows: Sale[] }) {
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{rows.map((row) => (
      <li key={row.id} className="flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
        <OrderLink row={row} className="press block flex-1 rounded-t-[14px] p-3.5 active:bg-primary-soft">
          <strong className="tnum block text-[17px] leading-[1.3] font-bold">{row.code}</strong>
          <span className="tnum mt-0.5 block text-[15px] wrap-anywhere text-ink-2">{customerNameLabel(row.customer.name)}, {phoneLabel(row.customer.phone)}</span>
          <span className="mt-2.5 flex justify-between gap-3 text-[15px]"><span className="text-ink-2">Огноо</span><span className="tnum font-semibold">{dayLabel(row.createdAt)}</span></span>
          <span className="mt-1.5 flex justify-between gap-3 text-[15px]"><span className="text-ink-2">Бараа</span><span className="min-w-0 text-right font-semibold"><Goods row={row} /></span></span>
        </OrderLink>
        <div className="border-t border-line px-3.5 py-2.5"><Amount row={row} /></div>
      </li>
    ))}</ul>
  );
}
