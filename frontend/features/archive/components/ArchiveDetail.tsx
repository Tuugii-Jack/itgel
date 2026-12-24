import { OrderBadge, PageHead, Panel, ProductStatusBadge } from "@/components/admin/shared";
import { Stats } from "@/components/admin/Stats";
import { ProductImage } from "@/components/ProductImage";
import { Badge, Empty, ErrorNote, Skeleton } from "@/components/ui";
import { adminApi } from "@/lib/api";
import { customerNameLabel, dayLabel, money, num, phoneLabel } from "@/lib/format";
import { formatPlaceLine } from "@/lib/locations";
import { formatSelections } from "@/lib/options";
import { useWide } from "@/lib/useWide";
import type { ArchiveProduct } from "@/types";
import { useKeyed } from "@/lib/useKeyed";
import { ArchiveOrders } from "./ArchiveOrders";

type Props = { id: string; back: { label: string; onClick: () => void } };
type Buyer = ArchiveProduct["buyers"][number];
const fetchProduct = (id: string) => adminApi.archiveProduct(id);
const fetchCustomer = (id: string) => adminApi.archiveCustomer(id);

function Waiting({ title, back, error, retry }: { title: string; back: Props["back"]; error: string | null; retry: () => unknown }) {
  if (error) return <><PageHead title={title} back={back} /><ErrorNote onRetry={retry}>{error}</ErrorNote></>;
  return <div role="status" aria-label="Ачаалж байна"><PageHead title={<Skeleton className="h-9 w-56" />} hint={<Skeleton className="mt-1 h-5 w-40" />} back={back} /><Skeleton className="mb-3.5 h-[148px] rounded-[14px] lg:mb-5 lg:h-[96px]" /><Skeleton className="h-[320px] rounded-[14px]" /></div>;
}

/** Нэг барааны бүх түүх: гаргалт бүр, хэн авсан. */
export function ArchiveProductView({ id, back }: Props) {
  const { data, error, reload } = useKeyed(id, fetchProduct);
  if (!data) return <Waiting title="Бараа" back={back} error={error} retry={reload} />;
  const { product, rounds, summary, buyers } = data;
  return (
    <div>
      <PageHead
        title={<span className="flex items-center gap-3.5"><ProductImage src={product.images[0]} alt="" className="size-14 shrink-0 rounded-[10px]" /><span className="min-w-0 wrap-anywhere">{product.name}</span></span>}
        hint={<span className="flex flex-wrap items-center gap-2">{product.category && `${product.category}, `}{summary.roundCount} гаргалт{product.deleted && <Badge>Устгасан бараа</Badge>}</span>}
        back={back}
      />
      <div className="flex flex-col gap-3.5 lg:gap-5">
        <Stats label="Барааны нийлбэр" items={[{ label: "Хэдэн хүн авсан", value: num(summary.customerCount) }, { label: "Нийт ширхэг", value: num(summary.qty) }, { label: "Нийт дүн", value: money(summary.revenue) }]} />
        <Panel title="Гаргалтууд" className="overflow-clip">
          {rounds.length === 0 ? <Empty>Гаргалт алга.</Empty> : <ul className="m-0 list-none p-0">{rounds.map((round) => (
            <li key={round.id} className="flex flex-col gap-2 border-t border-line px-4 py-3.5 first:border-t-0 lg:px-6">
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
                <span className="flex flex-wrap items-center gap-2 text-[15px] text-ink-2"><strong className="tnum text-[17px] font-bold text-ink">{round.roundNo}-р гаргалт</strong><ProductStatusBadge status={round.status} />{round.deleted && <Badge tone="danger">Устгасан</Badge>}{round.closeAt ? `${dayLabel(round.closeAt)}-нд хаагдсан` : "Бэлэн бараа"}</span>
                <span className="tnum text-[15px] text-ink-2">Үнэ {money(round.sellPrice)}, {round.customerCount} хүн, {round.qty} ш, <strong className="text-[16px] font-bold whitespace-nowrap text-ink">{money(round.revenue)}</strong></span>
              </div>
              <Variants buyers={buyers.filter((buyer) => buyer.roundNo === round.roundNo && !buyer.cancelled && !buyer.orderDeleted)} />
            </li>
          ))}</ul>}
        </Panel>
        <Buyers buyers={buyers} />
      </div>
    </div>
  );
}

const optionsOf = (buyer: Buyer) => formatSelections(buyer.selections, buyer.size, buyer.color);

/** Аль өнгө, хэмжээ нь хэдэн ширхэг зарагдсан. */
function Variants({ buyers }: { buyers: Buyer[] }) {
  const totals = new Map<string, number>();
  for (const buyer of buyers) totals.set(optionsOf(buyer) || "Сонголтгүй", (totals.get(optionsOf(buyer) || "Сонголтгүй") ?? 0) + buyer.qty);
  if (totals.size === 0) return null;
  return <ul className="tnum m-0 flex list-none flex-wrap gap-2 p-0 text-[15px]">{[...totals].sort((a, b) => b[1] - a[1]).map(([label, qty]) => <li key={label} className="max-w-full rounded-[8px] bg-surface-2 px-2.5 py-1 wrap-anywhere">{label}, <strong className="font-semibold">{qty} ш</strong></li>)}</ul>;
}

function Buyers({ buyers }: { buyers: Buyer[] }) {
  const wide = useWide();
  const badge = (buyer: Buyer) => <span className="flex flex-wrap gap-1.5">{buyer.cancelled ? <Badge tone="danger">Бараа цуцлагдсан</Badge> : <OrderBadge status={buyer.status} />}{buyer.orderDeleted && <Badge tone="danger">Устгасан</Badge>}</span>;
  const order = (buyer: Buyer) => `${buyer.code}, ${dayLabel(buyer.createdAt)}${buyer.roundNo !== null ? `, ${buyer.roundNo}-р гаргалт` : ""}`;
  const cell = "border-t border-line px-3 py-3 align-middle";
  const head = "bg-surface px-3 py-[11px] text-left text-[14px] font-semibold text-ink-2";
  const title = <h2 className="m-0 text-[19px] leading-tight font-bold text-secondary max-lg:mb-3 lg:px-6 lg:py-[18px] lg:text-[20px]">Хэн авсан <span className="tnum text-[15px] font-medium text-ink-2">{buyers.length}</span></h2>;
  if (buyers.length === 0) return <section aria-label="Хэн авсан">{title}<Empty>Захиалга байхгүй.</Empty></section>;
  if (!wide) {
    return (
      <section aria-label="Хэн авсан">{title}<ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{buyers.map((buyer) => (
        <li key={buyer.id} className="tnum flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
          <div className="flex flex-1 flex-col gap-1 p-3.5"><strong className="text-[17px] leading-[1.3] font-bold wrap-anywhere">{customerNameLabel(buyer.customer.name)}</strong><span className="text-[15px] text-ink-2">{phoneLabel(buyer.customer.phone)}</span><span className="text-[15px] text-ink-2">{order(buyer)}</span>{optionsOf(buyer) && <span className="text-[15px] wrap-anywhere">{optionsOf(buyer)}</span>}<span className="mt-1">{badge(buyer)}</span></div>
          <div className="flex items-center justify-between gap-3 border-t border-line px-3.5 py-2.5"><strong className="text-[18px] font-extrabold">{money(buyer.total)}</strong><span className="text-[15px] font-semibold">{buyer.qty} ш</span></div>
        </li>
      ))}</ul></section>
    );
  }
  return (
    <section aria-label="Хэн авсан" className="overflow-clip rounded-[14px] border border-line bg-bg">
      {title}
      <table className="tnum w-full table-fixed border-separate border-spacing-0 text-[15px] leading-[1.4]">
        <thead><tr><th className={`${head} pl-5`}>Хэрэглэгч</th><th className={`${head} w-[23%]`}>Захиалга</th><th className={`${head} w-[19%]`}>Сонголт</th><th className={`${head} w-[18%]`}>Явц</th><th className={`${head} w-[15%] pr-5 text-right!`}>Дүн</th></tr></thead>
        <tbody>{buyers.map((buyer) => (
          <tr key={buyer.id}>
            <td className={`${cell} pl-5`}><strong className="block text-[16px] font-bold wrap-anywhere">{customerNameLabel(buyer.customer.name)}</strong><span className="text-ink-2">{phoneLabel(buyer.customer.phone)}</span></td>
            <td className={cell}><strong className="block font-semibold">{buyer.code}</strong><span className="text-ink-2">{dayLabel(buyer.createdAt)}{buyer.roundNo !== null && `, ${buyer.roundNo}-р гаргалт`}</span></td>
            <td className={`${cell} wrap-anywhere`}>{optionsOf(buyer) || "Сонголтгүй"}</td><td className={cell}>{badge(buyer)}</td>
            <td className={`${cell} pr-5 text-right`}><strong className="block text-[16px] font-bold">{money(buyer.total)}</strong><span className="text-ink-2">{buyer.qty} ш</span></td>
          </tr>
        ))}</tbody>
      </table>
    </section>
  );
}

/** Нэг хүний бүх захиалга, устгасан, цуцалсантай нь. */
export function ArchiveCustomerView({ id, back }: Props) {
  const { data, error, reload } = useKeyed(id, fetchCustomer);
  if (!data) return <Waiting title="Хэрэглэгч" back={back} error={error} retry={reload} />;
  const { customer, summary, topProducts, orders } = data;
  const place = customer.district || customer.khoroo ? `, ${formatPlaceLine(customer.district, customer.khoroo)}` : "";
  return (
    <div>
      <PageHead title={<span className="wrap-anywhere">{customerNameLabel(customer.name)}</span>} hint={<span className="tnum">{phoneLabel(customer.phone)}{place}</span>} back={back} />
      <div className="flex flex-col gap-3.5 lg:gap-5">
        <Stats label="Хэрэглэгчийн нийлбэр" items={[
          { label: "Захиалга", value: num(summary.orderCount), note: summary.cancelledCount > 0 ? `Цуцалсан, устгасан ${summary.cancelledCount}` : undefined }, { label: "Нийт ширхэг", value: num(summary.qty) },
          { label: "Нийт төлсөн", value: money(summary.spent) }, { label: "Үлдэгдэл", value: money(summary.dueTotal), tone: summary.dueTotal > 0 ? "warn" : undefined },
        ]} />
        {topProducts.length > 0 && <Panel title="Хамгийн их авдаг бараа" className="overflow-clip"><ul className="m-0 list-none p-0">{topProducts.map((product) => <li key={product.productId} className="tnum flex items-center justify-between gap-4 border-t border-line px-4 py-3 text-[16px] first:border-t-0 lg:px-6"><span className="min-w-0 font-semibold wrap-anywhere">{product.name}</span><span className="shrink-0 text-right text-[15px] text-ink-2">{product.qty} ш<strong className="ml-4 text-[16px] font-bold text-ink max-sm:ml-0 max-sm:block">{money(product.total)}</strong></span></li>)}</ul></Panel>}
        <ArchiveOrders title="Бүх захиалга" orders={orders} hideCustomer />
      </div>
    </div>
  );
}
