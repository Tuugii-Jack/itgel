"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { CallButton, PageHead } from "@/components/admin/shared";
import { buttonClass, Empty, ErrorNote, LinkPending, Skeleton, Stale } from "@/components/ui";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi } from "@/lib/api";
import { customerNameLabel, phoneLabel } from "@/lib/format";
import { useKeyed } from "@/lib/useKeyed";
import { PEOPLE_TABS } from "../../lib/people";
import { GoodsSection, PurchaseSection } from "./PersonGoods";
import { PersonHistory } from "./PersonHistory";
import { PersonMoney } from "./PersonMoney";

const fetchPerson = (id: string) => adminApi.personOrders(id);

/** Нэг хүний бүх бараа, үлдэгдэл, түүх. Барааны мөр бүр захиалгынхаа дэлгэрэнгүй рүү орно. */
export function PersonPage({ id, onBack, onOpenOrder, onChanged }: { id: string; onBack: () => void; onOpenOrder: (orderId: string, swapItem?: string) => void; onChanged: () => void }) {
  const { user } = useAdminSession();
  const { data, fresh, error, reload } = useKeyed(id, fetchPerson);
  const back = { label: "Захиалга", onClick: onBack }, canWrite = isFullAdmin(user?.role), admin = user?.role === "ADMIN";
  if (!data) {
    return (
      <>
        <PageHead title="Хэрэглэгч" back={back} />
        {error ? <ErrorNote onRetry={reload}>{error}</ErrorNote> : <div role="status" aria-label="Ачаалж байна" className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:gap-5"><Skeleton className="h-[180px] rounded-[14px] lg:order-2" /><Skeleton className="h-[420px] rounded-[14px]" /></div>}
      </>
    );
  }
  const { customer, goods, orders } = data;
  const changed = async () => { onChanged(); await reload(); };
  const cancelled = orders.filter((order) => order.status === "CANCELLED"), unpaid = orders.filter((order) => !order.ordered && order.status !== "CANCELLED");
  return (
    <div>
      <PageHead
        title={<span className="wrap-anywhere">{customerNameLabel(customer.name)}</span>}
        hint={<span className="tnum">{[phoneLabel(customer.phone), customer.email].filter(Boolean).join(", ")}</span>}
        back={back}
        actions={<>
          <CallButton name={customer.name} phone={customer.phone} text className="rounded-[10px]!" />
          {canWrite && <Link href={`/workspace/shop/orders/new?customer=${encodeURIComponent(customer.id)}`} prefetch={false} className={buttonClass({ variant: "outline" })}><Plus className="size-5" aria-hidden />Захиалга шивэх<LinkPending /></Link>}
          {data.ready > 0 && <Link href={`/workspace/shop/handover?person=${encodeURIComponent(customer.id)}`} prefetch={false} className={buttonClass()}>Бараа олгох, {data.ready} ш<LinkPending /></Link>}
        </>}
      />
      {error && <div className="mb-4"><ErrorNote onRetry={reload}>{error}</ErrorNote></div>}
      <Stale busy={!fresh && !error}>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,400px)] lg:grid-rows-[auto_1fr] lg:items-start lg:gap-5">
          <PersonMoney data={data} admin={admin} onOpenOrder={onOpenOrder} onPaid={changed} className="lg:col-start-2 lg:row-start-1" />
          <div className="flex min-w-0 flex-col gap-4 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:gap-5">
            {goods.length + unpaid.length + cancelled.length === 0 && <section className="rounded-[14px] border border-line bg-bg"><Empty>Захиалга алга.</Empty></section>}
            {PEOPLE_TABS.map((tab) => <GoodsSection key={tab} tab={tab} goods={goods.filter((row) => row.tab === tab)} onOpenOrder={onOpenOrder} />)}
            <PurchaseSection title="Төлөөгүй" note="Гурван цэсэнд ороогүй, нийлүүлэгч рүү захиалагдаагүй." orders={unpaid} customer={customer.name} onChanged={admin ? changed : undefined} onOpenOrder={onOpenOrder} />
            <PurchaseSection title="Цуцлагдсан" orders={cancelled} customer={customer.name} onOpenOrder={onOpenOrder} />
          </div>
          {data.history && <PersonHistory events={data.history} onOpenOrder={onOpenOrder} className="lg:col-start-2 lg:row-start-2" />}
        </div>
      </Stale>
    </div>
  );
}
