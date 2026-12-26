import { printHandoverReceipt, type HandoverReceiptStore } from "@/lib/printing/handoverReceipt";
import type { AdminOrderDetail, HandoverCustomer, HandoverCustomerItem, HandoverHistoryDay } from "@/types";

export type Found = AdminOrderDetail & {
  canHandOver: boolean;
  blockReason: string | null;
  pickableItemIds?: string[];
};

/** Баримтад орох мөр: ирсэн эсвэл аль хэдийн өгсөн, хүргэлтээр явахгүй. */
export function isReceiptItem(item: {
  cancelled?: boolean;
  canPick?: boolean;
  fulfilment?: "PICKUP" | "DELIVERY" | null;
  itemStatus: HandoverCustomerItem["itemStatus"] | AdminOrderDetail["items"][number]["itemStatus"];
}): boolean {
  if (item.cancelled) return false;
  if (item.fulfilment === "DELIVERY" && item.itemStatus !== "handed_over") return false;
  return item.canPick === true || item.itemStatus === "arrived" || item.itemStatus === "handed_over";
}

export type DueOrderLine = {
  code: string;
  dueAmount: number;
  shopDueAmount?: number;
  leasingDueAmount?: number;
  isLeasing?: boolean;
  subtotal: number;
  deliveryFee: number;
  storageFee: number;
  cargoFee?: number;
  paidAmount: number;
};

export function printHistoryRow(row: HandoverHistoryDay["rows"][number], store?: HandoverReceiptStore) {
  if (row.items.length === 0) throw new Error("Хэвлэх бараа байхгүй.");
  printHandoverReceipt({
    customerName: row.name,
    customerPhone: row.phone,
    orderCodes: row.orderCodes,
    items: row.items.map((item) => ({ orderCode: row.orderCodes[0] ?? "", name: item.name, selections: item.selections, size: item.size, color: item.color, qty: item.qty })),
    cashTaken: row.cash,
    cardTaken: row.card,
    bankTaken: row.bank,
    store,
    issuedAt: row.at,
  });
}

type ReceiptItem = Pick<HandoverCustomerItem, "name" | "selections" | "size" | "color" | "qty" | "unitPrice"> & { orderCode: string };

/** `due` — дэлгүүрт авах дүн. Мөнгийг QPay-ээр авдаг тул төлөхөөс өмнө хэвлэсэн баримтад л гарна. */
export function printReceipt(customer: Pick<HandoverCustomer, "name" | "phone">, items: ReceiptItem[], due: number, store?: HandoverReceiptStore) {
  if (items.length === 0) throw new Error("Хэвлэх бараа байхгүй.");
  printHandoverReceipt({
    customerName: customer.name,
    customerPhone: customer.phone,
    items: items.map(({ orderCode, name, selections, size, color, qty, unitPrice }) => ({ orderCode, name, selections, size, color, qty, unitPrice })),
    collectedAmount: Math.max(0, due),
    store,
  });
}
