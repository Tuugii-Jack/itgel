import { goodsLabel } from "@/lib/orderName";
import { OrderBadge } from "@/components/admin/shared";
import { Badge, Empty } from "@/components/ui";
import { customerNameLabel, dayTimeLabel, money, phoneLabel } from "@/lib/format";
import { formatSelections } from "@/lib/options";
import { PAY_TEXT } from "@/lib/orderPayLine";
import { PAYMENT_LABEL_SHORT, PAYMENT_TONE } from "@/lib/payment";
import { useWide } from "@/lib/useWide";
import type { ArchiveOrder } from "@/types";

const Marks = ({ order }: { order: ArchiveOrder }) => <span className="flex flex-wrap gap-1.5"><OrderBadge status={order.status} label={order.statusLabel} />{order.deleted && <Badge tone="danger">Устгасан</Badge>}</span>;

function Who({ order, hideCustomer }: { order: ArchiveOrder; hideCustomer?: boolean }) {
  return (
    <span className="tnum block min-w-0">
      <strong className="block text-[17px] leading-[1.3] font-bold wrap-anywhere">{goodsLabel(order)}</strong>
      {!hideCustomer && <span className="mt-0.5 block text-[15px] wrap-anywhere text-ink-2">{customerNameLabel(order.customer.name)}, <span className="whitespace-nowrap">{phoneLabel(order.customer.phone)}</span></span>}
      <span className="block text-[14px] wrap-anywhere text-ink-2">{dayTimeLabel(order.createdAt)}{order.batch && `, ${order.batch.name}`}</span>
    </span>
  );
}

/** Захиалгын мөр бүр тэр үеийнхээ нэр, үнээр. Цуцалсан мөр зураастай үлдэнэ. */
const Items = ({ order }: { order: ArchiveOrder }) => (
  <ul className="tnum m-0 flex list-none flex-col gap-1 p-0 text-[15px] leading-[1.4]">{order.items.map((item) => {
    const options = formatSelections(item.selections, item.size, item.color);
    return <li key={item.id} className={`wrap-anywhere ${item.cancelled ? "text-ink-2 line-through" : ""}`}>{item.name}{options && <span className="text-ink-2">, {options}</span>}, {item.qty} ш, <span className="whitespace-nowrap">{money(item.total)}</span></li>;
  })}</ul>
);

const Amount = ({ order }: { order: ArchiveOrder }) => (
  <span className="tnum block">
    <strong className="block text-[18px] leading-tight font-extrabold lg:text-[16px]">{money(order.subtotal)}</strong>
    <span className={`block text-[14px] font-semibold ${PAY_TEXT[PAYMENT_TONE[order.paymentState]]}`}>{PAYMENT_LABEL_SHORT[order.paymentState]}</span>
    {order.dueAmount > 0 && !order.deleted && order.status !== "CANCELLED" && <span className="block text-[14px] font-semibold text-warn">{money(order.dueAmount)} дутуу</span>}
  </span>
);

/** Архивын захиалга. Устгасан, цуцалсныг НУУХГҮЙ, зөвхөн тэмдэглэнэ: тэр үед юу болсон нь хэвээр үлдэнэ. */
export function ArchiveOrders({ title, orders, hideCustomer }: { title: string; orders: ArchiveOrder[]; /** Нэг хүний түүхэнд нэрийг давтахгүй. */ hideCustomer?: boolean }) {
  const wide = useWide();
  if (orders.length === 0) return <Empty>Захиалга байхгүй.</Empty>;
  if (!wide) {
    return (
      <section aria-label={title}>
        <h2 className="m-0 mb-3 text-[19px] leading-tight font-bold text-secondary">{title}</h2>
        <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{orders.map((order) => (
          <li key={order.id} className="flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
            <div className="flex flex-1 flex-col gap-2.5 p-3.5"><Who order={order} hideCustomer={hideCustomer} /><Marks order={order} /><Items order={order} /></div>
            <div className="border-t border-line px-3.5 py-2.5"><Amount order={order} /></div>
          </li>
        ))}</ul>
      </section>
    );
  }
  const cell = "border-t border-line px-3 py-3 align-top";
  const head = "bg-surface px-3 py-[11px] text-left text-[14px] font-semibold text-ink-2";
  return (
    <section aria-label={title} className="overflow-clip rounded-[14px] border border-line bg-bg">
      <table className="w-full table-fixed border-separate border-spacing-0">
        <thead><tr><th className={`${head} w-[28%] pl-5`}>{title}</th><th className={head}>Бараа</th><th className={`${head} w-[20%]`}>Явц</th><th className={`${head} w-[19%] pr-5 text-right!`}>Дүн</th></tr></thead>
        <tbody>{orders.map((order) => <tr key={order.id}><td className={`${cell} pl-5`}><Who order={order} hideCustomer={hideCustomer} /></td><td className={cell}><Items order={order} /></td><td className={cell}><Marks order={order} /></td><td className={`${cell} pr-5 text-right`}><Amount order={order} /></td></tr>)}</tbody>
      </table>
    </section>
  );
}
