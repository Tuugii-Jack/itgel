"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { CallButton, PageHead } from "@/components/admin/shared";
import { SearchField } from "@/components/admin/SearchField";
import { Stats } from "@/components/admin/Stats";
import { Button, buttonClass, Empty, ErrorNote, Skeleton, Stale, Tabs } from "@/components/ui";
import { canViewReports, isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { customerNameLabel, fromCount, money, num, phoneLabel, relativeDay } from "@/lib/format";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminCustomer } from "@/types";
import { useCustomers } from "../hooks/useCustomers";
import { CreateCustomer } from "./CreateCustomer";
import { CustomerDetail } from "./CustomerDetail";

const close = () => updateWorkspaceQuery({ id: null, order: null, orders: null });

export function CustomersPage() {
  const [id] = useWorkspaceQuery("id");
  const scroll = useRef(0);
  const open = useCallback((next: string) => {
    scroll.current = window.scrollY;
    updateWorkspaceQuery({ id: next });
  }, []);
  // Нэг хүний хуудаснаас буцахад жагсаалт өмнөх байрлалдаа.
  useEffect(() => {
    window.scrollTo(0, id ? 0 : scroll.current);
  }, [id]);
  const page = useCustomers(!id);
  if (id) return <CustomerDetail key={id} id={id} onBack={close} onChanged={page.markChanged} />;
  return <List {...page} onOpen={open} />;
}

function List({ q, unverified, list, loading, fresh, moreLoading, error, load, loadMore, markChanged, onOpen }: ReturnType<typeof useCustomers> & { onOpen: (id: string) => void }) {
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const wide = useWide();
  const [creating, setCreating] = useState(false);
  const rows = list?.rows ?? [];
  // Сервер зөвхөн нийт тоог өгдөг. Бусад нь ачаалсан мөрөөс: бүгд ачаалагдаагүй бол аль хэсгийнх болохыг хэлнэ.
  const part = list && rows.length < list.total ? `Харагдаж байгаа ${fromCount(rows.length)}` : undefined;
  const spent = rows.reduce((sum, row) => sum + row.totalSpent, 0);

  return (
    <div>
      <PageHead
        title="Хэрэглэгчид"
        back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }}
        actions={canWrite && <Button size="sm" variant={creating ? "outline" : "primary"} aria-expanded={creating} onClick={() => setCreating(!creating)}>{creating ? "Болих" : <><Plus className="size-5" aria-hidden />Хэрэглэгч нэмэх</>}</Button>}
      />
      {canWrite && creating && <CreateCustomer onCreated={(id) => { setCreating(false); markChanged(); onOpen(id); }} />}

      {list ? (
        <Stats label="Хэрэглэгчийн тоо" className="mb-3.5 lg:mb-5" items={[
          { label: q || unverified ? "Олдсон" : "Нийт хэрэглэгч", value: num(list.total) },
          { label: "Дахин захиалсан", value: num(rows.filter((row) => row.orderCount > 1).length), note: part },
          ...(canViewReports(user?.role) ? [
            { label: "Нийт зарцуулсан", value: money(spent), note: part },
            { label: "Нэг хүний дундаж", value: money(rows.length ? Math.round(spent / rows.length) : 0), note: part },
          ] : []),
        ]} />
      ) : !error && <Skeleton className="mb-3.5 h-[148px] rounded-[14px] lg:mb-5 lg:h-[90px]" />}

      <div className="flex flex-col lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Нэр, утас, и-мэйл" className="mb-3.5 lg:order-1 lg:mx-5 lg:my-4" />
        <Tabs className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 lg:px-3" label="Хэрэглэгчийн шүүлт" value={unverified ? "unverified" : ""} onChange={(next) => updateWorkspaceQuery({ phone: next || null })} items={[
          { id: "", label: "Бүгд", count: fresh && !unverified ? list?.total : undefined },
          { id: "unverified", label: "Утас баталгаажаагүй", count: fresh && unverified ? list?.total : undefined },
        ]} />
        <div className="lg:order-2 lg:border-t lg:border-line">
          {error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
          <Stale busy={list !== null && (loading || !fresh) && !error}>
            {list === null ? !error && <div aria-hidden className="flex flex-col gap-2.5 lg:gap-0">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[195px] rounded-[14px] lg:m-3 lg:h-[50px]" />)}</div>
              : rows.length === 0 ? <Empty>Хэрэглэгч олдсонгүй.</Empty>
              : wide ? <CustomerTable rows={rows} onOpen={onOpen} /> : <CustomerCards rows={rows} onOpen={onOpen} />}
          </Stale>
          {list && fresh && list.page < list.pages && <div className="flex justify-center pt-4 lg:border-t lg:border-line lg:py-4"><Button variant="outline" onClick={loadMore} loading={moreLoading}>Цааш үзэх, {num(list.total - rows.length)} үлдсэн</Button></div>}
        </div>
      </div>
    </div>
  );
}

/** Шинэ цонхонд нээж болох жинхэнэ холбоос. Энгийн даралт жагсаалтаа хадгалж нээнэ. */
function OpenLink({ row, onOpen, className, children, label }: { row: AdminCustomer; onOpen: (id: string) => void; className: string; children: ReactNode; label?: string }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(row.id);
  };
  return <a href={`/workspace/shop/customers?id=${encodeURIComponent(row.id)}`} aria-label={label} onClick={open} className={className}>{children}</a>;
}

const lastOrder = (row: AdminCustomer) => (row.lastOrderAt ? relativeDay(row.lastOrderAt) : "Захиалаагүй");

function Warnings({ row }: { row: AdminCustomer }) {
  return <>
    {!row.phoneVerified && <span className="block text-[14px] font-semibold text-warn">Утас баталгаажаагүй</span>}
    {row.email && !row.emailVerified && <span className="block text-[14px] font-semibold text-warn">И-мэйл баталгаажаагүй</span>}
  </>;
}

type RowsProps = { rows: AdminCustomer[]; onOpen: (id: string) => void };

function CustomerTable({ rows, onOpen }: RowsProps) {
  const cell = "border-t border-line px-3 py-[11px] align-middle";
  const head = "px-3 py-[11px] text-left text-[14px] font-semibold text-ink-2";
  return (
    <table className="w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
      <thead><tr className="bg-surface"><th className={`${head} pl-5`}>Хэрэглэгч</th><th className={`${head} w-[14%]`}>Захиалга</th><th className={`${head} w-[20%]`}>Нийт зарцуулсан</th><th className={`${head} w-[18%]`}>Сүүлд</th><th className={`${head} w-[158px] pr-5`}><span className="sr-only">Үйлдэл</span></th></tr></thead>
      <tbody>{rows.map((row) => (
        <tr key={row.id} className="hover:bg-surface">
          <td className={`${cell} pl-5`}>
            <OpenLink row={row} onOpen={onOpen} className="block font-bold wrap-anywhere text-ink no-underline hover:underline">{customerNameLabel(row.name)}</OpenLink>
            <span className="tnum block text-[15px] text-ink-2">{phoneLabel(row.phone)}</span>
            {row.email && <span className="block truncate text-[14px] text-ink-2">{row.email}</span>}
            <Warnings row={row} />
          </td>
          <td className={`${cell} tnum`}>{row.orderCount} захиалга</td>
          <td className={`${cell} tnum font-bold`}>{money(row.totalSpent)}</td>
          <td className={`${cell} tnum`}>{lastOrder(row)}</td>
          <td className={`${cell} pr-5`}><div className="flex justify-end gap-1.5"><CallButton name={row.name} phone={row.phone} className="border-transparent" /><OpenLink row={row} onOpen={onOpen} label={`${customerNameLabel(row.name)} нээх`} className={buttonClass({ size: "sm", variant: "outline" })}>Нээх</OpenLink></div></td>
        </tr>
      ))}</tbody>
    </table>
  );
}

function CustomerCards({ rows, onOpen }: RowsProps) {
  return (
    <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{rows.map((row) => (
      <li key={row.id} className="flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
        <OpenLink row={row} onOpen={onOpen} className="press block flex-1 rounded-t-[14px] p-3.5 text-ink no-underline active:bg-primary-soft">
          <span className="block text-[17px] leading-[1.3] font-bold wrap-anywhere">{customerNameLabel(row.name)}</span>
          <span className="tnum mt-0.5 block text-[15px] text-ink-2">{phoneLabel(row.phone)}</span>
          {row.email && <span className="block truncate text-[15px] text-ink-2">{row.email}</span>}
          <Warnings row={row} />
          <span className="mt-2.5 flex justify-between gap-3 text-[15px]"><span className="text-ink-2">Захиалга</span><span className="tnum font-semibold">{row.orderCount} захиалга</span></span>
          <span className="mt-1.5 flex justify-between gap-3 text-[15px]"><span className="text-ink-2">Сүүлд</span><span className="tnum font-semibold">{lastOrder(row)}</span></span>
        </OpenLink>
        <div className="flex items-center justify-between gap-2 border-t border-line px-3.5 py-2">
          <strong className="tnum min-w-0 text-[18px] font-extrabold">{money(row.totalSpent)}</strong>
          <span className="flex shrink-0 gap-2"><CallButton name={row.name} phone={row.phone} className="border-transparent" /><OpenLink row={row} onOpen={onOpen} label={`${customerNameLabel(row.name)} нээх`} className={`${buttonClass({ size: "md", variant: "outline" })}`}>Нээх</OpenLink></span>
        </div>
      </li>
    ))}</ul>
  );
}
