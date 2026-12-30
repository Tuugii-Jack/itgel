"use client";

import { useCallback, useEffect, useRef, type MouseEvent, type ReactNode } from "react";
import { CallButton, PageHead, Panel } from "@/components/admin/shared";
import { SearchField } from "@/components/admin/SearchField";
import { Stats } from "@/components/admin/Stats";
import { Button, buttonClass, Empty, ErrorNote, Skeleton, Stale } from "@/components/ui";
import { CustomerOrders, owes } from "@/features/customers/components/CustomerDetail";
import { useCustomer } from "@/features/customers/hooks/useCustomer";
import { useCustomers } from "@/features/customers/hooks/useCustomers";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { canWriteLeasingMoney } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { leasingApi } from "@/lib/api";
import { customerNameLabel, dayLabel, money, num, phoneLabel } from "@/lib/format";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminCustomer } from "@/types";

const close = () => updateWorkspaceQuery({ id: null, order: null, orders: null });

/** Лизингийн хэрэглэгчид. Дэлгүүрийн хуудастай нэг жагсаалт, нэг уншилттай (`features/customers`), дата нь лизингийн API-аас. */
export function LeasingCustomersPage() {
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
  const page = useCustomers(!id, leasingApi);
  if (id) return <Detail key={id} id={id} onChanged={page.markChanged} />;
  return <List {...page} onOpen={open} />;
}

function List({ q, list, loading, fresh, moreLoading, error, load, loadMore, onOpen }: ReturnType<typeof useCustomers> & { onOpen: (id: string) => void }) {
  const wide = useWide();
  const rows = list?.rows ?? [];
  return (
    <div>
      <PageHead title="Хэрэглэгчид" hint={`Лизингийн шимтгэл төлсөн хүмүүс.${fresh && list ? ` ${num(list.total)} ${q.trim() ? "олдсон" : "хүн"}.` : ""}`} back={{ label: "Цэс", href: "/workspace/leasing/menu", phone: true }} />
      <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Нэр, утас, и-мэйл" className="mb-3.5 lg:mx-5 lg:my-4" />
        <div className="lg:border-t lg:border-line">
          {error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
          <Stale busy={list !== null && (loading || !fresh) && !error}>
            {list === null ? !error && <div aria-hidden className="flex flex-col gap-2.5 lg:gap-0">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[196px] rounded-[14px] lg:m-3 lg:h-[56px]" />)}</div>
              : rows.length === 0 ? <Empty>Хэрэглэгч олдсонгүй.</Empty>
              : wide ? <CustomerTable rows={rows} onOpen={onOpen} /> : <CustomerCards rows={rows} onOpen={onOpen} />}
          </Stale>
          {list && fresh && list.page < list.pages && <div className="flex justify-center pt-4 lg:border-t lg:border-line lg:py-4"><Button variant="outline" onClick={loadMore} loading={moreLoading}>Цааш үзэх, {num(list.total - rows.length)} үлдсэн</Button></div>}
        </div>
      </div>
    </div>
  );
}

type RowsProps = { rows: AdminCustomer[]; onOpen: (id: string) => void };

/** Шинэ цонхонд нээж болох жинхэнэ холбоос. Энгийн даралт жагсаалтаа хадгалж нээнэ. */
function OpenLink({ row, onOpen, className, children, label }: { row: AdminCustomer; onOpen: (id: string) => void; className: string; children: ReactNode; label?: string }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(row.id);
  };
  return <a href={`/workspace/leasing/customers?id=${encodeURIComponent(row.id)}`} aria-label={label} onClick={open} className={className}>{children}</a>;
}

function Debt({ row }: { row: AdminCustomer }) {
  const due = row.dueAmount ?? 0;
  return due > 0 ? <span className="text-warn">{money(due)}</span> : due < 0 ? <span className="text-info">{money(-due)} илүү</span> : <span className="text-ok">Үлдэгдэлгүй</span>;
}

function CustomerTable({ rows, onOpen }: RowsProps) {
  const cell = "border-t border-line px-3 py-[11px] align-middle";
  const head = "px-3 py-[11px] text-left text-[14px] font-semibold text-ink-2";
  return (
    <table className="tnum w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
      <thead><tr className="bg-surface"><th className={`${head} pl-5`}>Хэрэглэгч</th><th className={`${head} w-[10%]`}>Захиалга</th><th className={`${head} w-[17%]`}>Үлдэгдэл</th><th className={`${head} w-[16%]`}>Захиалгын дүн</th><th className={`${head} w-[15%]`}>Бүртгүүлсэн</th><th className={`${head} w-[214px] pr-5`}><span className="sr-only">Үйлдэл</span></th></tr></thead>
      <tbody>{rows.map((row) => (
        <tr key={row.id} className="hover:bg-surface">
          <td className={`${cell} pl-5`}>
            <OpenLink row={row} onOpen={onOpen} className="block font-bold wrap-anywhere text-ink no-underline hover:underline">{customerNameLabel(row.name)}</OpenLink>
            <span className="block text-[15px] text-ink-2">{phoneLabel(row.phone)}</span>
            {row.email && <span className="block truncate text-[14px] text-ink-2">{row.email}</span>}
          </td>
          <td className={cell}>{row.orderCount}</td>
          <td className={`${cell} font-bold`}><Debt row={row} /></td>
          <td className={cell}>{money(row.totalSpent)}</td>
          <td className={cell}>{dayLabel(row.createdAt)}</td>
          <td className={`${cell} pr-5`}><div className="flex justify-end gap-1.5"><CallButton name={row.name} phone={row.phone} text className="min-h-11! rounded-[10px]!" /><OpenLink row={row} onOpen={onOpen} label={`${customerNameLabel(row.name)} нээх`} className={buttonClass({ size: "sm", variant: "outline" })}>Нээх</OpenLink></div></td>
        </tr>
      ))}</tbody>
    </table>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => <span className="mt-1.5 flex justify-between gap-3 text-[15px]"><span className="text-ink-2">{label}</span><span className="text-right font-semibold">{children}</span></span>;

function CustomerCards({ rows, onOpen }: RowsProps) {
  return (
    <ul className="tnum m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{rows.map((row) => (
      <li key={row.id} className="flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
        <OpenLink row={row} onOpen={onOpen} className="press block flex-1 rounded-t-[14px] p-3.5 text-ink no-underline active:bg-primary-soft">
          <span className="block text-[17px] leading-[1.3] font-bold wrap-anywhere">{customerNameLabel(row.name)}</span>
          <span className="mt-0.5 mb-2.5 block text-[15px] text-ink-2">{phoneLabel(row.phone)}{row.email && <span className="block truncate">{row.email}</span>}</span>
          <Fact label="Захиалга">{row.orderCount}</Fact>
          <Fact label="Захиалгын дүн">{money(row.totalSpent)}</Fact>
          <Fact label="Бүртгүүлсэн">{dayLabel(row.createdAt)}</Fact>
        </OpenLink>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line px-3.5 py-2">
          <strong className="min-w-0 text-[18px] font-bold"><Debt row={row} /></strong>
          <span className="flex shrink-0 gap-2"><CallButton name={row.name} phone={row.phone} text className="min-h-11! rounded-[10px]!" /><OpenLink row={row} onOpen={onOpen} label={`${customerNameLabel(row.name)} нээх`} className={buttonClass({ size: "sm", variant: "outline" })}>Нээх</OpenLink></span>
        </div>
      </li>
    ))}</ul>
  );
}

function Detail({ id, onChanged }: { id: string; onChanged: () => void }) {
  const { user } = useAdminSession();
  const { data, loading, error, load } = useCustomer(id, leasingApi);
  const [orderId] = useWorkspaceQuery("order");
  const [filter] = useWorkspaceQuery("orders");
  const refresh = useCallback(() => { onChanged(); return load(); }, [load, onChanged]);
  // Захиалга дээр юм өөрчлөөд буцахад л тоо шинэчлэгдэнэ.
  const orderChanged = useDeferredReload(refresh, !orderId);
  const back = { label: "Хэрэглэгчид", onClick: close };
  const order = orderId && <OrderDetail orderId={orderId} api={leasingApi} canWrite={canWriteLeasingMoney(user?.role)} workspace="leasing" backLabel={customerNameLabel(data?.name)} onChanged={orderChanged} onClose={() => updateWorkspaceQuery({ order: null })} />;
  if (order) return order;
  if (!data) return error ? <><PageHead title="Хэрэглэгч" back={back} /><ErrorNote onRetry={load}>{error}</ErrorNote></> : <DetailSkeleton back={back} />;
  const debt = data.orders.filter(owes).reduce((sum, row) => sum + row.dueAmount, 0);
  return (
    <div>
      <PageHead title={<span className="wrap-anywhere">{customerNameLabel(data.name)}</span>} back={back} />
      {error && <div className="mb-3.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      <Stale busy={loading}>
        <div className="flex max-w-[900px] flex-col gap-3.5 lg:gap-5">
          <Panel className="flex flex-wrap items-center justify-between gap-3.5 p-4 lg:px-6 lg:py-5">
            <div className="min-w-0">
              <div className="tnum text-[28px] leading-tight font-extrabold tracking-[-0.02em] text-secondary">{data.phone ? phoneLabel(data.phone) : "Утасгүй"}</div>
              {data.email && <div className="mt-0.5 text-[16px] wrap-anywhere text-ink-2">{data.email}</div>}
            </div>
            <CallButton name={data.name} phone={data.phone} text className="rounded-[10px]! text-[16px]!" />
          </Panel>
          <Stats label="Лизингийн тоо" items={[
            { label: "Захиалга", value: data.stats.orderCount },
            { label: "Нийт", value: money(data.stats.totalSpent) },
            { label: "Үлдэгдэл", value: money(debt), tone: debt > 0 ? "warn" : undefined },
            { label: "Өгсөн", value: data.stats.handedOver },
          ]} />
          <CustomerOrders orders={data.orders} due={filter === "due"} />
        </div>
      </Stale>
    </div>
  );
}

function DetailSkeleton({ back }: { back: { label: string; onClick: () => void } }) {
  return (
    <div role="status" aria-label="Ачаалж байна">
      <PageHead title={<Skeleton className="h-9 w-48" />} back={back} />
      <div className="flex max-w-[900px] flex-col gap-3.5 lg:gap-5"><Skeleton className="h-[92px] rounded-[14px]" /><Skeleton className="h-[96px] rounded-[14px]" /><Skeleton className="h-[300px] rounded-[14px]" /></div>
    </div>
  );
}
