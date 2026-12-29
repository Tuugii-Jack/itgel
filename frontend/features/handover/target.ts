import { dayOf } from "@/lib/format";
import { orderName } from "@/lib/orderName";
import { leasingAccountDue, shopDueOf } from "@/lib/leasing";
import { selectionValues } from "@/lib/options";
import type { HandoverCustomer, HandoverCustomerItem } from "@/types";
import { isReceiptItem, type DueOrderLine, type Found } from "./utils";

/** Олгох нэг мөр. `ready` — агуулахад байгаа, `give` — яг одоо өгч болно (төлбөр нь бүрэн). */
export type GiveLine = {
  id: string;
  /** Захиалгаар нь бүлэглэнэ. Дэлгэцэд `ordered` гарна. */
  orderCode: string;
  /** «12-р сарын 28-ны захиалга» */
  ordered: string;
  name: string;
  image: string | null;
  choice: string;
  qty: number;
  pickable: number;
  handed: number;
  waiting: number;
  ready: boolean;
  give: boolean;
  delivery: boolean;
  leasing: boolean;
  cancelled: boolean;
};

export type CounterDue = { orderId: string; amount: number };

/** Кодоор олсон захиалга, нэр утсаар олсон хүн хоёулаа нэг дэлгэцтэй. */
export type GiveTarget = {
  key: string;
  customerId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  /** Ганц захиалга бол код нь: логикт л хэрэгтэй, дэлгэцэд `title`. */
  code: string | null;
  title: string | null;
  status: Found["status"] | null;
  lines: GiveLine[];
  orders: DueOrderLine[];
  shopDue: number;
  /** Дэлгүүрт карт, бэлэн, дансаар авч болох үлдэгдэл, захиалгын кодоор. */
  counter: ReadonlyMap<string, CounterDue>;
  leasingDue: number;
  blockReason: string | null;
  canPrint: boolean;
  receipt: ReceiptSource;
};

/** Баримт хэвлэхэд бараа нь анхны хэлбэрээрээ хэрэгтэй. */
export type ReceiptSource = { name: string | null; phone: string | null; items: Item[] };
type Item = Found["items"][number] | HandoverCustomerItem;

/** «…, 12-р сарын 28» → «12-р сарын 28-ны захиалга» */
const orderedOf = (title: string) => `${dayOf(title.slice(title.lastIndexOf(", ") + 2))} захиалга`;

function lineOf(item: Item, orderCode: string, title: string, leasing: boolean, give: boolean): GiveLine {
  const pickable = item.cancelled ? 0 : (item.pickableQty ?? 0);
  const delivery = item.fulfilment === "DELIVERY";
  return {
    id: item.id,
    orderCode,
    ordered: orderedOf(title),
    name: item.name,
    image: item.image ?? null,
    choice: selectionValues(item.selections, item.size, item.color),
    qty: item.qty,
    pickable,
    handed: item.handedOverQty ?? 0,
    waiting: item.cancelled ? 0 : (item.waitingQty ?? Math.max(0, item.qty - (item.arrivedQty ?? 0))),
    ready: pickable > 0 && !delivery,
    give: give && pickable > 0 && !delivery,
    delivery,
    leasing,
    cancelled: Boolean(item.cancelled),
  };
}

/** Дэлгүүрээс авах бараагүй, лизингийн үлдэгдэлтэй захиалгын мөнгийг дэлгүүрт авахгүй. Зарим нь хүргэлтээр явах бол бүтэн үлдэгдлээ төлнө. Серверийн дүрэмтэй ижил. */
function counterOf(orders: (DueOrderLine & { id: string })[], lines: { orderCode: string; item: Item }[]): ReadonlyMap<string, CounterDue> {
  const here = new Set(lines.filter(({ item }) => !item.cancelled && item.fulfilment !== "DELIVERY" && (item.pickableQty ?? 0) > 0).map((line) => line.orderCode));
  return new Map(orders.filter((order) => shopDueOf(order) > 0 && leasingAccountDue(order) <= 0 && here.has(order.code)).map((order) => [order.code, { orderId: order.id, amount: shopDueOf(order) }]));
}

export function orderTarget(order: Found): GiveTarget {
  const pickable = new Set(order.pickableItemIds ?? order.items.filter((item) => (item.pickableQty ?? 0) > 0).map((item) => item.id));
  const shopDue = shopDueOf(order);
  const open = order.canHandOver && shopDue <= 0, title = orderName(order);
  const orders = [{ code: order.code, title, subtotal: order.subtotal, deliveryFee: order.deliveryFee, storageFee: order.storageFee, cargoFee: order.cargoFee, paidAmount: order.paidAmount, dueAmount: order.dueAmount, isLeasing: order.isLeasing, shopDueAmount: shopDue, leasingDueAmount: leasingAccountDue(order) }];
  return {
    key: order.id,
    customerId: order.customer.id,
    name: order.customer.name,
    phone: order.customer.phone,
    email: order.customer.email ?? null,
    code: order.code,
    title,
    status: order.status,
    lines: order.items.map((item) => lineOf(item, order.code, title, Boolean(order.isLeasing), open && pickable.has(item.id))),
    orders,
    shopDue,
    counter: counterOf([{ ...orders[0]!, id: order.id }], order.items.map((item) => ({ item, orderCode: order.code }))),
    leasingDue: leasingAccountDue(order),
    blockReason: order.canHandOver ? null : order.blockReason,
    canPrint: order.items.some(isReceiptItem),
    receipt: { name: order.customer.name, phone: order.customer.phone, items: order.items },
  };
}

export function customerTarget(customer: HandoverCustomer): GiveTarget {
  return {
    key: customer.id,
    customerId: customer.id,
    name: customer.name,
    phone: customer.phone,
    email: customer.email,
    code: null,
    title: null,
    status: null,
    lines: customer.items.map((item) => lineOf(item, item.orderCode, item.orderTitle, Boolean(item.isLeasing), item.canPick)),
    orders: customer.orders ?? [],
    shopDue: customer.totals.shopDueAmount ?? customer.totals.dueAmount ?? 0,
    counter: counterOf((customer.orders ?? []).map((order) => ({ ...order, id: order.orderId })), customer.items.map((item) => ({ item, orderCode: item.orderCode }))),
    leasingDue: customer.totals.leasingDueAmount ?? 0,
    blockReason: null,
    canPrint: customer.items.some(isReceiptItem),
    receipt: { name: customer.name, phone: customer.phone, items: customer.items },
  };
}

/**
 * Баримтын мөр, тоо. Хэрэглэгч гарын үсэг зурдаг тул зөвхөн авсан, одоо авч байгаа тоо гарна: захиалсан ч ирээгүй нь биш.
 * `single` — нэг захиалга: өмнө авсан нь ч нэг баримтад. Олон захиалгатай хүнийх зөвхөн чагталсан бол.
 */
export function receiptRows(lines: Pick<GiveLine, "id" | "handed" | "pickable" | "delivery">[], { single, giving, ticked }: { single: boolean; giving: ReadonlyMap<string, number>; ticked: ReadonlySet<string> }): { id: string; qty: number }[] {
  const rows = lines.map((line) => ({ id: line.id, qty: (single || ticked.has(line.id) ? line.handed : 0) + (giving.get(line.id) ?? 0) })).filter((row) => row.qty > 0);
  return rows.length > 0 ? rows : lines.map((line) => ({ id: line.id, qty: line.handed + (line.delivery ? 0 : line.pickable) })).filter((row) => row.qty > 0);
}

/** Юуны төлбөр дутууг богино нэрээр: «Карго», «Агуулахын хураамж». */
export function dueParts(orders: DueOrderLine[]): string {
  const due = orders.filter((order) => shopDueOf(order) > 0);
  // Бараагаа бүрэн төлсөн бол үлдсэн нь зөвхөн хураамж.
  const goods = due.some((order) => !order.isLeasing && order.paidAmount < order.subtotal);
  return [goods && "Барааны үлдэгдэл", due.some((order) => (order.cargoFee ?? 0) > 0) && "Карго", due.some((order) => order.storageFee > 0) && "Агуулахын хураамж", due.some((order) => order.deliveryFee > 0) && "Хүргэлт"].filter(Boolean).join(", ") || "Үлдэгдэл";
}
