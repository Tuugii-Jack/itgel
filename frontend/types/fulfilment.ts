import type { DeliveryStatus, OrderStatus } from "./common";
import type { OrderItem } from "./orders";

/** Админ хүлээлгэн өгөх — хэрэглэгчийн бүх мөр. */
export interface HandoverCustomerItem extends OrderItem {
  costPriceSnapshot: number;
  profit: number;
  cancelledAt: string | null;
  cancelReason: string | null;
  orderId: string;
  orderCode: string;
  /** «Модон ор ба 1 бараа, 12-р сарын 28»: аль захиалгынх болохыг ялгана. */
  orderTitle: string;
  orderStatus: OrderStatus;
  orderStatusLabel: string;
  dueAmount: number;
  shopDueAmount?: number;
  storageFee: number;
  deliveryFee: number;
  paidAmount: number;
  subtotal: number;
  canPick: boolean;
  isLeasing?: boolean;
  leasingDueAmount?: number;
}

export interface HandoverOrderDue {
  orderId: string;
  code: string;
  title: string;
  status: OrderStatus;
  statusLabel: string;
  subtotal: number;
  deliveryFee: number;
  storageFee: number;
  cargoFee?: number;
  paidAmount: number;
  dueAmount: number;
  isLeasing?: boolean;
  shopDueAmount?: number;
  leasingDueAmount?: number;
}

export interface HandoverCustomer {
  id: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  totals: {
    items: number;
    waiting: number;
    arrived: number;
    handedOver: number;
    /** Дэлгүүрийн кассанд авах нийлбэр (лизингийн үлдэгдэл орохгүй). */
    dueAmount: number;
    shopDueAmount?: number;
    leasingDueAmount?: number;
  };
  /** Захиалга бүрийн төлбөрийн задаргаа. */
  orders: HandoverOrderDue[];
  items: HandoverCustomerItem[];
}

/** Хүлээлгэн өгөх үед авсан үлдэгдэл. */
export type HandoverPayMethod = "CASH" | "CARD" | "BANK_TRANSFER";

/** «Өнөөдрийн касс»-ын нэг аргын дүн. Буцаалт тусдаа. */
export interface CashboxSum { method: "CARD" | "CASH" | "BANK_TRANSFER" | "QPAY" | "OTHER" | "LEASING"; count: number; amount: number; refundCount: number; refundAmount: number }
export interface Cashbox {
  date: string;
  /** Зөвхөн өөрийн бүртгэсэн (STAFF). */
  own: boolean;
  methods: CashboxSum[];
  people: { name: string; methods: CashboxSum[] }[];
  rows: { id: string; at: string; kind: "PAYMENT" | "REFUND"; method: CashboxSum["method"]; amount: number; /** Буруу бүртгэсэн гэж залруулсан: дүнд ороогүй. */ corrected?: boolean; by: string; orderId: string; title: string; name: string | null }[];
}

export interface HandoverHistoryItem {
  name: string;
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
}

export interface HandoverHistoryRow {
  customerId: string;
  name: string | null;
  phone: string | null;
  at: string;
  items: HandoverHistoryItem[];
  cash: number;
  card: number;
  bank: number;
}

export interface HandoverHistoryDay {
  date: string;
  itemCount: number;
  customerCount: number;
  cash: number;
  card: number;
  bank: number;
  rows: HandoverHistoryRow[];
  unknownRecords?: {
    title: string;
    customerId: string;
    name: string | null;
    phone: string | null;
    at: string;
    label: string;
  }[];
}

export interface HandoverHistory {
  year: number;
  month: number;
  days: HandoverHistoryDay[];
  summary: {
    itemCount: number;
    customerCount: number;
    cash: number;
    card: number;
    bank: number;
  };
}

export interface AdminDeliveryItem {
  name: string;
  /** Сонгосон өнгө, кодынх нь зураг. */
  image?: string | null;
  qty: number;
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
}

export interface AdminDelivery {
  id: string;
  scheduledDay: string;
  district: string;
  khoroo: string | null;
  addressText: string | null;
  /** Бүртгэлтэй хүргэгч. Өмнө нэрийг нь бичсэн хүргэлтэд байхгүй. */
  courierId: string | null;
  courierName: string | null;
  /** Гараар сонгосон, эсвэл өмнө нэрийг нь бичсэн: дүүргийн хүргэгч солигдоход дагахгүй. */
  courierManual: boolean;
  status: DeliveryStatus;
  order: {
    id: string;
    code: string;
    status: OrderStatus;
    dueAmount: number;
    cargoFee?: number;
    note: string | null;
    customer: { name: string | null; phone: string | null };
    items: AdminDeliveryItem[];
  };
}

export type DeliveryStage = "prepare" | "out" | "done";
/** Нэг шатны нэг хүргэлт. Бэлдэх дотор `id` нь хүргэлтийнх, бусад шатанд жолоочид өгсөн нэг удаагийнх. */
export interface StageDelivery {
  id: string;
  stage: DeliveryStage;
  /** Сонгосон, эсвэл бүрэн төлсөн цагийн хожуу нь: 48, 72 цагийн тоолол эндээс. */
  chosenAt: string;
  givenAt: string | null;
  deliveredAt: string | null;
  /** Нэг «Тийм»-ээр хамт өгсөн нь ижил. */
  batchId: string | null;
  courierId: string | null;
  courierName: string | null;
  courierManual: boolean;
  /** Нэг хүний нэг хаяг: ижил бол зэрэгцэж гарна. */
  door: string;
  district: string;
  khoroo: string | null;
  addressText: string | null;
  /** `shopDueAmount` — дэлгүүрт төлөх үлдэгдэл: 0 болтол жолоочид өгөхгүй. */
  order: Omit<AdminDelivery["order"], "items"> & { shopDueAmount: number; items: (AdminDeliveryItem & { itemId: string })[] };
}
export interface StageMeta { counts: Record<DeliveryStage, number>; pages: number; busy: boolean }
export interface StageResult { done: string[]; failed: { id: string; name: string | null; message: string }[] }

export interface DeliveryHistoryDistrict {
  name: string;
  count: number;
  delivered: number;
}

export interface DeliveryHistoryCourier {
  name: string;
  count: number;
  delivered: number;
}

export interface DeliveryHistoryDay {
  date: string;
  total: number;
  pending: number;
  assigned: number;
  delivered: number;
  districts: DeliveryHistoryDistrict[];
  couriers: DeliveryHistoryCourier[];
}

/** Хүргэх хүн. Сайт руу нэвтэрдэггүй. */
export interface Courier {
  id: string;
  name: string;
  phone: string;
  isActive: boolean;
  /** Хариуцах газар, `AdminDelivery.district`-ийн бичлэгээр: «Сүхбаатар» (дүүрэг), «Сүхбаатар аймаг». */
  areas: string[];
  /** Бэлдэх хүргэлт. */
  open: number;
  /** Жолоочид өгсөн, хүргээгүй. */
  out?: number;
}
export interface CourierBoard {
  couriers: Courier[];
  places: { city: string[]; aimag: string[] };
  /** Хүргэгчгүй газар, тэнд хүлээж байгаа хүргэлт. */
  unassigned: { place: string; open: number }[];
}
type CourierRef = { id: string; name: string } | null;
/** Хуваарь солиход юу болох. */
export interface CourierPlan {
  changes: { place: string; from: CourierRef; to: CourierRef; deliveries: number }[];
  /** Идэвхгүй болоход: гараар түүнд өгсөн хүргэлт. */
  chosen: number;
  total: number;
  /** Гараар сонгосноороо үлдэх хүргэлт. */
  staying: number;
}

export interface DeliveryHistory {
  year: number;
  month: number;
  /** Өнөөдрөөс өмнөх, хүргэгдээгүй бүх хүргэлт, аль ч сарын. */
  overdue: number;
  days: DeliveryHistoryDay[];
  summary: {
    total: number;
    pending: number;
    assigned: number;
    delivered: number;
  };
}
