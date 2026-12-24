"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { PageHead } from "@/components/admin/shared";
import { SearchField } from "@/components/admin/SearchField";
import { SmsPreviewDialog } from "@/components/leasing/SmsPreviewDialog";
import { Button, buttonClass, Empty, ErrorNote, LinkButton, LinkPending, Skeleton, Stale, Tabs, type TabItem } from "@/components/ui";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { canWriteLeasingMoney } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { leasingApi } from "@/lib/api";
import { money, todayLabel } from "@/lib/format";
import { hasCustomizedSms } from "@/lib/smsEditOnce";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminOrderRow } from "@/types";
import { DEFAULT_GOODS, goodsOf, reminderAmount, SMS_KIND, type Goods } from "../goods";
import { useLeasingOrders } from "../hooks/useLeasingOrders";
import { canRemind, useScheduleSms } from "../hooks/useScheduleSms";
import { LeasingOrdersList } from "./LeasingOrdersList";
import { peopleOf, SendDialog, SmsBar, SmsCard, TemplateDialog } from "./ScheduleSms";

const NONE: AdminOrderRow[] = [];
const EMPTY: Record<Goods, string> = {
  pay_due_today: "Өнөөдөр төлөгдөх хуваарь алга.", pay_overdue: "Хоцорсон хуваарь алга.", arrived_unpaid: "Ирсэн ч төлбөр дутуу захиалга алга.", arrived: "Ирсэн бараатай захиалга алга.",
  not_arrived: "Ирээгүй захиалга алга.", resale: "Бэлэн борлуулалт алга.", all: "Лизингийн захиалга алга.",
};
/** Гарчгийн хажуугийн нийлбэр. Бүх мөр ачаалагдсан үед л: дутуу жагсаалтын нийлбэрийг бүтэн мэт харуулахгүй. */
const TOTAL: Partial<Record<Goods, { label: string; sentence: (people: number, sum: string) => string }>> = {
  pay_due_today: { label: "Өнөөдөр төлөх", sentence: (people, sum) => `Өнөөдөр ${people} хүн ${sum} төлөх ёстой.` },
  pay_overdue: { label: "Хоцорсон", sentence: (people, sum) => `${people} хүний ${sum} төлөлт хоцорсон.` },
  arrived_unpaid: { label: "Ирсэн, төлөөгүй", sentence: (people, sum) => `${people} хүний бараа ирсэн, ${sum} дутуу.` },
};

export function LeasingOrdersPage() {
  const { user } = useAdminSession();
  const [openId, setOpenId] = useWorkspaceQuery("order");
  const [goodsRaw] = useWorkspaceQuery("goods");
  const [search] = useWorkspaceQuery("q", "", true);
  const goods = goodsOf(goodsRaw);
  const page = useLeasingOrders(goods, search, !openId);
  const markChanged = useDeferredReload(page.reload, !openId);
  const sms = useScheduleSms(SMS_KIND[goods], page.fresh ? page.list!.rows : NONE, !openId);
  const scroll = useRef(0);
  const open = useCallback((id: string) => {
    scroll.current = window.scrollY;
    setOpenId(id);
  }, [setOpenId]);
  // Дэлгэрэнгүйгээс буцахад жагсаалт өмнөх байрлалдаа.
  useEffect(() => {
    window.scrollTo(0, openId ? 0 : scroll.current);
  }, [openId]);
  if (openId) return <OrderDetail orderId={openId} api={leasingApi} canWrite={canWriteLeasingMoney(user?.role)} workspace="leasing" onClose={() => setOpenId(null)} onChanged={markChanged} />;
  return <List goods={goods} search={search} page={page} sms={sms} onOpen={open} />;
}

function List({ goods, search, page, sms, onOpen }: { goods: Goods; search: string; page: ReturnType<typeof useLeasingOrders>; sms: ReturnType<typeof useScheduleSms>; onOpen: (id: string) => void }) {
  const { list, fresh, loading, moreLoading, error, summary, load, loadMore } = page;
  const roomy = useWide("side");
  const [editing, setEditing] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const kind = SMS_KIND[goods];
  const rows = list?.rows ?? NONE;
  const preview = fresh ? rows.find((order) => order.id === previewId) : undefined;

  const counts: Partial<Record<Goods, number>> = summary ? { pay_due_today: summary.payDueToday, pay_overdue: summary.payOverdue, arrived_unpaid: summary.arrivedUnpaid, arrived: summary.arrivedUnpaid + summary.arrivedPaid, not_arrived: summary.notArrived, resale: summary.resaleCount, all: summary.total } : {};
  const tabs: TabItem<Goods>[] = ([["pay_due_today", "Өнөөдөр төлөх"], ["pay_overdue", "Хоцорсон"], ["arrived_unpaid", "Ирсэн, төлөөгүй"], ["arrived", "Ирсэн"], ["not_arrived", "Ирээгүй"], ["resale", "Бэлэн борлуулалт"], ["all", "Бүгд"]] as [Goods, string][])
    .map(([id, label]) => {
      const count = id === goods && fresh && !search.trim() ? list?.total : counts[id];
      return id === "pay_overdue" && count ? { id, label: <>{label}<span className="tnum text-danger">{count}</span></> } : { id, label, count };
    });
  const total = kind && fresh && list && !search.trim() && rows.length > 0 && rows.length >= list.total ? { ...TOTAL[goods]!, people: peopleOf(rows), sum: money(rows.reduce((sum, order) => sum + reminderAmount(order, kind), 0)) } : null;
  const remindable = kind !== undefined && rows.length > 0;
  const skipped = kind && fresh ? rows.length - sms.sendable.length : 0;

  return (
    <div className={remindable && !roomy ? "max-lg:pb-16" : ""}>
      <PageHead
        title="Лизингийн захиалга"
        hint={<><span className="max-lg:hidden">{todayLabel()}</span><span className="tnum lg:hidden">{total ? total.sentence(total.people, total.sum) : todayLabel()}</span></>}
        actions={total && <div className="tnum text-right max-lg:hidden"><div className="text-[15px] text-ink-2">{total.label}, {total.people} хүн</div><div className="text-[32px] leading-[1.15] font-extrabold tracking-[-0.03em] text-secondary">{total.sum}</div></div>}
      />
      <SearchField value={search} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Код, нэр, утас" className="mb-3.5 lg:max-w-[420px]" />
      <div className="lg:mb-5 lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <Tabs label="Төлөлт" className="max-lg:-mx-4 max-lg:mb-3.5 max-lg:px-4 md:max-lg:-mx-6 md:max-lg:px-6 lg:border-b-0! lg:px-2.5" items={tabs} value={goods} onChange={(next) => updateWorkspaceQuery({ goods: next === DEFAULT_GOODS ? null : next })} />
      </div>
      {search.trim() && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-[15px] text-ink-2">
          <span className="tnum">{fresh ? `${list!.total} захиалга олдсон` : "Хайж байна…"}</span>
          <Button size="sm" variant="ghost" onClick={() => updateWorkspaceQuery({ q: null })}>Шүүлт цэвэрлэх</Button>
        </div>
      )}
      {error && <div className="mb-3.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}

      <div className={remindable && roomy ? "grid grid-cols-[minmax(0,1fr)_290px] items-start gap-5 min-[1360px]:grid-cols-[minmax(0,721fr)_minmax(0,380fr)]" : ""}>
        <div className="min-w-0">
          {remindable && !roomy && (
            <div className="mb-2.5 flex items-center justify-between gap-3">
              <label className="tnum flex min-h-11 items-center gap-3 text-[15px] font-semibold"><input type="checkbox" aria-label="Бүгдийг сонгох" disabled={!fresh || sms.sendable.length === 0} checked={allOn(sms)} onChange={(event) => sms.toggleAll(event.target.checked)} className="ml-3.5 size-[26px] accent-secondary lg:hidden" />{sms.selected.length} / {sms.sendable.length} сонгосон</label>
              <LinkButton disabled={!sms.ready} onClick={() => setEditing(true)} className="shrink-0 text-[15px]">Загвар засах</LinkButton>
            </div>
          )}
          <Stale busy={list !== null && (loading || !fresh) && !error}>
            {list === null ? !error && <div aria-hidden className="flex flex-col gap-2.5">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[158px] rounded-[14px] lg:h-[89px]" />)}</div>
              : rows.length === 0 ? <Empty>{search.trim() ? "Захиалга олдсонгүй." : EMPTY[goods]}</Empty>
              : <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg"><LeasingOrdersList orders={rows} kind={kind} locked={!fresh} isOn={(order) => canRemind(order) && sms.isOn(order.id)} isCustom={sms.isCustom} allOn={fresh && allOn(sms)} onToggle={sms.toggle} onToggleAll={sms.toggleAll} onOpen={onOpen} onMessage={setPreviewId} /></div>}
          </Stale>
          {skipped > 0 && <p className="tnum mt-3 mb-0 text-[15px] text-ink-2">{skipped} захиалгад SMS илгээхгүй: утасгүй, эсвэл бэлэн борлуулалт.</p>}
          {list && fresh && list.page < list.pages && <div className="flex justify-center pt-4"><Button variant="outline" onClick={loadMore} loading={moreLoading}>Цааш үзэх, {list.total - rows.length} үлдсэн</Button></div>}
          {remindable && !roomy && <SmsBar sms={sms} />}
        </div>
        {remindable && roomy && (
          <div className="sticky top-[95px] flex flex-col gap-5">
            <SmsCard sms={sms} onEdit={() => setEditing(true)} />
            <section className="rounded-[14px] border border-line bg-bg px-[22px] pt-5 pb-[22px]">
              <h2 className="m-0 text-[20px] leading-tight font-bold text-secondary">Итгэлд төлөх</h2>
              <p className="mt-1.5 mb-4 text-[16px] leading-[1.45] text-ink-2">Төлөөгүй тооцоогоо харж, QPay-ээр төлнө.</p>
              <Link href="/workspace/leasing/itgel" prefetch={false} className={buttonClass({ variant: "outline", full: true })}>Тооцоо нээх<ArrowRight className="size-[18px]" aria-hidden /><LinkPending /></Link>
            </section>
          </div>
        )}
      </div>

      {kind && <TemplateDialog sms={sms} kind={kind} open={editing} onClose={() => setEditing(false)} />}
      {/* Илгээж байхад «Буцах» дарж таб солигдвол хоосон цонх үлдэхгүй. */}
      {kind && <SendDialog key={kind} sms={sms} />}
      {preview && (
        <SmsPreviewDialog
          title="Явуулах SMS"
          name={preview.customer.name}
          phone={preview.customer.phone}
          defaultText={sms.textFor(preview)}
          canEdit={!hasCustomizedSms(preview.customer.id)}
          confirmLabel={hasCustomizedSms(preview.customer.id) ? "Хаах" : "Тохируулах"}
          onClose={() => setPreviewId(null)}
          onConfirm={(text) => { if (!hasCustomizedSms(preview.customer.id)) sms.customize(preview, text); setPreviewId(null); }}
        />
      )}
    </div>
  );
}

const allOn = (sms: ReturnType<typeof useScheduleSms>) => sms.sendable.length > 0 && sms.selected.length === sms.sendable.length;
