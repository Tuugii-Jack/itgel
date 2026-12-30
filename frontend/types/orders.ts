import type {
  CargoPayMethod,
  DeliveryStatus,
  Fulfilment,
  InventoryOwnerKind,
  OrderStatus,
  PaymentState,
  ProductStatus,
} from "./common";
import type { QpayInvoice } from "./payments";
import type { BatchSummary } from "./batches";
import type { LeasingPayKind, LeasingPayPlan } from "./leasing";

export interface OrderItem {
  /** Серверийн бодсон төлөв: «Замд», «2 нь ирсэн, 1 нь замд». */
  stateLabel?: string;
  states?: GoodsPart[];
  id: string;
  /** Хэсэгчилсэн цуцлалт — дүнд ордоггүй. */
  cancelled: boolean;
  productId: string;
  /** Аль тойргоос захиалсан бэ. */
  roundId: string;
  name: string;
  /** Барааны эхний зураг. */
  image?: string | null;
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
  /** Хэсэгчилсэн ирэлт — 0..qty. */
  arrivedQty?: number;
  /** Хэсэгчилсэн олголт — 0..qty. Огноог тоо мэт бүү ашигла. */
  handedOverQty?: number;
  pickableQty?: number;
  waitingQty?: number;
  /** Ирээгүй ширхэг нь багцаар замд гарсан. Захиалгын жагсаалтад л ирнэ. */
  onTheWay?: boolean;
  unitPrice: number;
  total: number;
  /** Мөрийн карго — тойргийн нэгж карго × ширхэг. Хүргэлтээр авахад төлнө. */
  cargoFee?: number;
  /** Захиалах үед амласан огноо — тойрог дахин гарсан ч хөдлөхгүй. */
  arriveFrom: string | null;
  arriveTo: string | null;
  arrivedAt?: string | null;
  cancelledAt?: string | null;
  handedOverAt: string | null;
  transferredAt?: string | null;
  transferredQty?: number;
  /** Ирсэн мөр бүрийн авах арга — захиалгад хольж болно. */
  fulfilment?: Fulfilment | null;
  /** waiting | arrived | handed_over | cancelled */
  itemStatus: "waiting" | "arrived" | "handed_over" | "cancelled";
  /** Сар бүрийн 10/20/30 — YYYY-MM-DD. Цуцлаагүй бол null. */
  refundPayoutOn?: string | null;
  /** Админ данс руу шилжүүлснийг баталгаажуулсан. */
  refundPaid?: boolean;
}

export interface TimelineStep {
  key:
    | "placed"
    | "confirmed"
    | "sent_to_supplier"
    | "in_transit"
    | "arrived"
    | "handed_over"
    | "cancelled";
  label: string;
  status: "done" | "current" | "pending";
  at: string | null;
  estimatedAt: string | null;
}

export interface DeliveryInfo {
  scheduledDay: string;
  district: string;
  khoroo: string | null;
  addressText: string | null;
  fee: number;
  status: DeliveryStatus;
  courierName: string | null;
}

/** Хэрэглэгчийн нэг хүргэлтийн явц: сонгосон, жолоочид өгсөн, гарт очсон. */
export interface OrderDelivery {
  id: string;
  stage: "chosen" | "given" | "received";
  chosenAt: string;
  givenAt: string | null;
  deliveredAt: string | null;
  courierName: string | null;
  district: string;
  khoroo: string | null;
  addressText: string | null;
  items: { name: string; qty: number }[];
}

export interface StorageInfo {
  freeDays: number;
  feePerDay: number;
  /** Бүтэн ирсэн, аваагүй мөрүүдийн үнэгүй үлдсэн хоногийн хамгийн бага. */
  freeDaysLeft: number | null;
  billableItemDays: number;
  fee: number;
}

export interface PublicOrder {
  code: string;
  status: OrderStatus;
  statusLabel: string;
  subtotal: number;
  deliveryFee: number;
  storageFee: number;
  cargoFee: number;
  cargoPayMethod: CargoPayMethod | null;
  storage?: StorageInfo;
  paidAmount: number;
  refundedAmount: number;
  dueAmount: number;
  paymentState: PaymentState;
  payeeKind?: InventoryOwnerKind;
  writtenOffAmount?: number;
  debtClosedAt?: string | null;
  isLeasing?: boolean;
  leasingFee?: number;
  leasingFeePaid?: boolean;
  leasingFeePaidAmount?: number;
  leasingPrincipalPaid?: number;
  leasingPrincipalDue?: number;
  nextPayAmount?: number;
  nextPayKind?: LeasingPayKind;
  payPlan?: LeasingPayPlan | null;
  shopDueAmount?: number;
  unpaidCargoFee?: number;
  contact?: {
    kind: "SHOP" | "LEASING";
    title: string;
    phone: string | null;
    chatUrl: string | null;
  };
  /** Хэрэглэгч "шилжүүлсэн" гэж мэдэгдсэн огноо. Төлбөр орсны баталгаа биш. */
  paymentClaimedAt: string | null;
  fulfilment: Fulfilment | null;
  canChooseFulfilment: boolean;
  /** Авах аргаа сонгосон, жолоочид өгөөгүй бараатай. */
  canRechoose?: boolean;
  /** Дэлгүүрийн дансанд төлөх дүн. Лизингийн захиалгад карго, хураамж нь. */
  shopDue?: number;
  createdAt: string;
  customer: { name: string | null; phone: string | null; email?: string };
  items: OrderItem[];
  /** Захиалгын хамгийн ойрын буцаалтын 10/20/30. */
  refundPayoutOn?: string | null;
  /** Админ данс руу шилжүүлснийг баталгаажуулсан. */
  refundPaid?: boolean;
  batch: BatchSummary | null;
  delivery: DeliveryInfo | null;
  deliveries?: OrderDelivery[];
  timeline: TimelineStep[];
  nextAction?: {
    key: string;
    title: string;
    detail: string;
    cta: "pay" | "contact" | "pickup" | "fulfilment" | null;
    nextPayAmount: number | null;
    nextPayAt: string | null;
    etaFrom: string | null;
    etaTo: string | null;
    pickupQr: string | null;
    progress: { key: string; label: string; reached: boolean; current: boolean }[];
  };
}

/** «Миний захиалга»-ын нэг мөр: `GET /me/goods`. */
export interface CustomerGoods {
  id: string;
  orderCode: string;
  name: string;
  image: string | null;
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
  states: GoodsPart[];
  /** Хамгийн хоцорсон ширхгийн төлөв. */
  state: GoodsState;
  /** Явцын зурвасын будагдсан хэсэг, 0–4. */
  step: number;
  stateLabel: string;
  at: string | null;
  eta: { from: string; to: string | null } | null;
  delivery: { qty: number; out: number } | null;
  /** Сонгосон авах арга. `canRechoose` — жолоочид өгөөгүй тул сольж болно. */
  method: Fulfilment | null;
  canRechoose: boolean;
  refundPayoutOn: string | null;
  refundPaid: boolean;
  orderedAt: string;
}
/** Захиалсны дараа төлөх үлдсэн мөнгө. `CARGO` нь авах аргаа сонгосон ирсэн бараанд. */
export interface GoodsBalance { orderCode: string; name: string; kind: "GOODS" | "LEASING" | "CARGO"; amount: number; late: boolean; dueDay: string | null; /** Каргогоо дэлгүүрт төлнө гэж сонгосон. */ atStore?: boolean }
export interface CustomerGoodsPage {
  data: CustomerGoods[];
  meta: { total: number; page: number; pageSize: number; pages: number; counts: Record<"all" | "ordered" | "arrived" | "taken", number> };
  /** Ирсэн, авах аргаа сонгоогүй бараа, тэдгээрийн төлөх карго. */
  arrived: { count: number; cargo: number; /** Эхний 3 барааных. */ images: (string | null)[] };
  /** Авах аргаа сонгоод төлөөгүй: бүгд нэг QR-аар. */
  toPay: { amount: number; codes: string[] } | null;
  balances: GoodsBalance[];
}

export interface ArrivedLine extends Pick<OrderItem, "id" | "name" | "selections" | "size" | "color" | "qty"> {
  image: string | null;
  arrivedQty: number;
  pickableQty: number;
  cargo: number;
  /** Өөрөө авбал энэ мөрийн агуулахын хураамж. */
  storage: number;
  method: Fulfilment | null;
}
export interface ArrivedOrder {
  code: string;
  createdAt: string;
  account: "SHOP" | "LEASING";
  /** Бүх мөрийг тэр аргаар авбал QPay-ээр төлөх дүн. */
  due: Record<Fulfilment, number>;
  goodsDue: number;
  payAtStore: boolean;
  place: { district: string; khoroo: string | null; addressText: string | null } | null;
  /** Хүргэлтэд бэлдэж байгаа, гараагүй: шинэ хаяг бичвэл хамт очно. */
  preparing: { id: string; name: string }[];
  lines: ArrivedLine[];
}
/** Ирсэн, аваагүй бараа: `GET /me/goods/arrived`. */
export interface ArrivedGoods { orders: ArrivedOrder[]; place: ArrivedOrder["place"]; freeDaysLeft: number | null }
/** Олон захиалгын нэг QR. */
export interface CombinedQpay extends QpayInvoice { shares: { code: string; name: string; amount: number }[] }

/** Сагсан дахь төлөөгүй захиалга: `GET /me/cart`. */
export interface CartOrder {
  code: string;
  createdAt: string;
  /** `stock` — бэлэн барааны авч болох дээд тоо. Урьдчилсан захиалгад null. */
  items: (OrderItem & { stock?: number | null })[];
  subtotal: number;
  paidAmount: number;
  dueAmount: number;
  /** Одоо QPay-ээр төлөх дүн: лизингт шимтгэл, бусад нь бүтэн үлдэгдэл. */
  payAmount: number;
  isLeasing: boolean;
  leasingFee: number;
  payeeKind: InventoryOwnerKind;
  canSwitch: boolean;
  /** Төлөх боломжгүй шалтгаан: захиалга авах хугацаа дууссан. */
  blocked: string | null;
  /** Мөнгө огт ороогүй. */
  removable: boolean;
  /** Өөрийн үүсгэсэн, мөнгө огт ороогүй: барааг нь нэг нэгээр хасаж, тоог нь солино. */
  editable: boolean;
}

/** Захиалгаас буцаж серверийн сагсанд үлдсэн бараа, одоогийн үнэ, үлдэгдлээр. `productId` нь тойргийн дугаар. */
export interface SavedCartLine {
  id: string;
  productId: string;
  name: string;
  image: string | null;
  type: "order" | "ready";
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
  price: number;
  /** Захиалсан үеийн үнэ нь өөр байсан бол. */
  priceWas: number | null;
  arriveFrom: string;
  arriveTo: string;
  stock: number;
  ownerKind: InventoryOwnerKind;
  /** Захиалга нь хаагдсан, дууссан бол `false`. */
  available: boolean;
  noCombo: boolean;
  /** Захиалга нь хараахан эхлээгүй бол эхлэх цаг. */
  startAt?: string;
}

export interface MyOrder {
  code: string;
  status: OrderStatus;
  statusLabel: string;
  subtotal: number;
  deliveryFee: number;
  storageFee: number;
  cargoFee: number;
  cargoPayMethod: CargoPayMethod | null;
  paidAmount: number;
  refundedAmount: number;
  dueAmount: number;
  paymentState: PaymentState;
  isLeasing?: boolean;
  leasingFee?: number;
  leasingFeePaid?: boolean;
  leasingPrincipalDue?: number;
  nextPayAmount?: number;
  nextPayKind?: LeasingPayKind;
  payPlan?: LeasingPayPlan | null;
  fulfilment: Fulfilment | null;
  canChooseFulfilment: boolean;
  itemCount: number;
  items: OrderItem[];
  /** Жолоочид байгаа ширхэг, мөрийн id-аар. Хүргэлтийн шат байхгүй сервер илгээхгүй. */
  withCourier?: Record<string, number>;
  refundPayoutOn?: string | null;
  refundPaid?: boolean;
  delivery: DeliveryInfo | null;
  timeline: TimelineStep[];
  createdAt: string;
  handedOverAt: string | null;
  contact?: PublicOrder["contact"];
  nextAction?: PublicOrder["nextAction"];
}

export interface CreatedOrder {
  code: string;
  status: OrderStatus;
  statusLabel: string;
  subtotal: number;
  /** Шилжүүлэх дүн — төлбөр үргэлж 100%. Лизингт эхлээд 10% шимтгэл. */
  dueAmount: number;
  isLeasing?: boolean;
  leasingFee?: number;
  payeeKind?: InventoryOwnerKind;
  createdAt: string;
  splitOrders?: CreatedOrder[];
}

/** Дууссан эсэх: бүх ширхэг очсон, бүх төлбөр бүрэн. Сервер тооцно, гараар тэмдэглэдэггүй. */
export interface OrderCompletion {
  done: boolean;
  /** Бараа бүгд очсон. `done` биш бол төлбөр нь дутуу. */
  handed: boolean;
  completedAt: string | null;
  by: "PICKUP" | "DELIVERY" | "BOTH" | null;
  courierName: string | null;
}
export type OrderMissing =
  | { kind: "WAITING" | "TO_HAND" | "TO_DELIVER"; name: string; qty: number }
  | { kind: "SHOP_DUE" | "LEASING_DUE"; amount: number };

/** Нэг ширхгийн харагдах төлөв. Дотоод `status`-аас ялгаатай: бараа бүрээр, ачааны багцаар бодогдоно. */
export type GoodsState = "UNPAID" | "ORDERED" | "ON_THE_WAY" | "ARRIVED" | "TAKEN" | "CANCELLED";
/** Урагшилснаас нь эхэлсэн ширхгүүд. */
export interface GoodsPart { state: GoodsState; qty: number }

export type PeopleTab = "ordered" | "arrived" | "taken";
export type PeopleSub = "waiting" | "transit" | "none" | "pickup" | "delivery";
/** Админы «Захиалга»-ын нэг мөр: нэг хүн, зөвхөн тухайн цэсний бараа, дүнгээрээ. */
export interface PersonRow {
  customer: { id: string; name: string | null; phone: string };
  images: (string | null)[];
  /** «Модон ор ба 1 бараа» */
  goods: string;
  pieces: number;
  parts: { key: PeopleSub; qty: number }[];
  at: string;
  amount: number;
  due: number;
  /** Дэлгүүрт авах нь. Лизингийнхийг лизингийн дансанд төлнө. */
  shopDue: number;
  leasingDue: number;
}
export interface PeopleMeta { total: number; page: number; pageSize: number; pages: number; counts: Record<PeopleTab, number>; subs: Partial<Record<PeopleSub, number>> }
export interface PersonGoods {
  key: string; itemId: string; orderId: string; tab: PeopleTab; state: GoodsState; stateLabel: string; name: string; image: string | null;
  selections: Record<string, string>; size: string | null; color: string | null; qty: number; amount: number;
  /** ADMIN-д, сольж болох мөрөнд л. */
  swap: boolean;
  method: "PICKUP" | "DELIVERY" | null; orderedAt: string; at: string | null;
}
/** Хүний нэг худалдан авалт. `ordered` — төлөөгүй биш, «Захиалсан» болсон. */
export interface PersonPurchase { id: string; title: string; goods: string; createdAt: string; status: OrderStatus; ordered: boolean; isLeasing: boolean; subtotal: number; due: number; shopDue: number; claimed: boolean }
export interface PersonEvent { id: string; at: string; by: string; orderId: string; order: string; title: string; detail: string | null }
export interface PersonOrders {
  customer: { id: string; name: string | null; phone: string; email: string | null };
  goods: PersonGoods[];
  orders: PersonPurchase[];
  /** Захиалсан барааны үлдэгдэл: жагсаалтынхтай ижил тоо. */
  due: number;
  /** Сагсанд байгаа, төлөөгүй дүн. */
  cartDue: number;
  /** Дэлгүүрт олгоход бэлэн ширхэг. */
  ready: number;
  /** Зөвхөн ADMIN, OWNER-т. */
  history: PersonEvent[] | null;
}

export interface AdminOrderRow {
  id: string;
  code: string;
  /** «Модон ор ба 1 бараа, 12-р сарын 28». Дотоод код дэлгэцэд гарахгүй. */
  title: string;
  status: OrderStatus;
  /** «Замд», «2 нь ирсэн, 1 нь замд». */
  statusLabel: string;
  states?: GoodsPart[];
  customer: {
    id: string;
    name: string | null;
    phone: string | null;
    email?: string | null;
  };
  itemCount: number;
  subtotal: number;
  deliveryFee: number;
  storageFee: number;
  cargoFee: number;
  cargoPayMethod?: CargoPayMethod | null;
  paidAmount: number;
  refundedAmount: number;
  dueAmount: number;
  shopDueAmount?: number;
  paymentState: PaymentState;
  isLeasing?: boolean;
  leasingFee?: number;
  leasingFeePaid?: boolean;
  leasingFeePaidAmount?: number;
  leasingPrincipalPaid?: number;
  leasingPrincipalDue?: number;
  leasingDueAmount?: number;
  nextPayAmount?: number;
  nextPayKind?: LeasingPayKind;
  payPlan?: LeasingPayPlan | null;
  payeeKind?: InventoryOwnerKind;
  writtenOffAmount?: number;
  debtClosedAt?: string | null;
  debtCloseReason?: string | null;
  mixedOwnership?: boolean;
  attributedMoney?: boolean;
  unallocatedPaid?: number;
  unallocatedRefunded?: number;
  isResale?: boolean;
  paymentClaimedAt: string | null;
  profit: number;
  fulfilment: Fulfilment | null;
  /** Цуцлагдсан бол `null`. */
  completion?: OrderCompletion | null;
  batch: BatchSummary | null;
  createdAt: string;
  deletedAt?: string | null;
  purgeAt?: string | null;
  /** Soft-delete-ээс хойш бүрмөсөн устгах хүртэл үлдсэн хоног. */
  daysLeft?: number | null;
}

export interface AdminOrderDetail extends Omit<AdminOrderRow, "itemCount" | "completion"> {
  /** Бүтэн төлөгдөөгүй байхад ADMIN «Захиалсан»-д оруулсан. */
  placedByAdminAt?: string | null;
  completion?: (OrderCompletion & { missing: OrderMissing[] }) | null;
  items: (OrderItem & {
    stateLabel?: string;
    states?: GoodsPart[];
    costPriceSnapshot: number;
    profit: number;
    cancelledAt: string | null;
    cancelReason: string | null;
    itgel?: {
      id: string;
      status: string;
      statusLabel: string;
      amount: number;
      paidAmount: number;
      remainingAmount: number;
      confirmedAt: string;
    } | null;
  })[];
  total: number;
  netPaid: number;
  paymentStateLabel: string;
  note: string | null;
  delivery: DeliveryInfo | null;
  timeline: TimelineStep[];
  updatedAt: string;
  qpayInvoiceId?: string | null;
  qpayInvoiceAt?: string | null;
  /** Засаж болох эсэх. Зөвхөн ADMIN-д ирнэ, бусдад `null`. */
  edit?: OrderEditRules | null;
  edits?: OrderEditRecord[];
}

/** `null` — болно, бичвэр — яагаад болохгүй. */
export interface OrderEditRules {
  /** Дэлгэц дээрх захиалга: хооронд нь өөрчлөгдвөл сервер хадгалахгүй. */
  version: string;
  blocked: string | null;
  addBlocked: string | null;
  /** Мөрийн id-гаар. */
  lines: Record<string, string | null>;
  /** «Солих»: мөрийн id-гаар, `null` — болно, бичвэр — яагаад болохгүй. */
  swaps?: Record<string, string | null>;
}
export interface OrderEditLine { name: string; selections: Record<string, string>; qty: number; unitPrice: number }
/** `from` хоосон бол нэмсэн бараа. `to` хоёр мөртэй бол нэмсэн ширхэг нь өөр үнэтэй. */
export interface OrderEditChange { from: OrderEditLine | null; to: OrderEditLine[] }
export interface OrderEditRecord { id: string; at: string; by: string | null; reason: string | null; changes: OrderEditChange[]; totalFrom: number; totalTo: number; dueTo: number; /** «Солих»-оор хийсэн бол. */ swap?: Omit<OrderSwapFacts, "waiting"> | null }
export interface OrderEditMoney { subtotal: number; cargoFee: number; storageFee: number; total: number; netPaid: number; dueAmount: number }
export interface OrderEditPreview { changes: OrderEditChange[]; before: OrderEditMoney; after: OrderEditMoney }
export interface SwapWaiter { name: string | null; orderedAt: string; qty: number }
/** `WRONG` — өөр өнгө ирсэн, `REQUEST` — хэрэглэгч хүссэн. */
export interface OrderSwapFacts { reason: "WRONG" | "REQUEST"; arrival: "HERE" | "LATER"; price: "ORIGINAL" | "NEW" | null; old: "READY" | "NOTE" | null; oldArrived: number; waiting: SwapWaiter[] }
export interface OrderSwapPreview extends OrderEditPreview { swap: OrderSwapFacts }
export interface OrderSwapRequest { itemId: string; roundId: string; selections: Record<string, string>; qty: number; reason: "WRONG" | "REQUEST"; arrival: "HERE" | "LATER"; price?: "ORIGINAL" | "NEW"; old?: "READY" | "NOTE" }
export interface OrderSwapInfo { version: string; blocked: string | null; qty: number; arrivedQty: number; /** Хуучин барааг бэлэн болгож болохгүй шалтгаан. */ readyBlocked: string | null; rounds: { id: string; roundNo: number; own: boolean; ready: boolean; shipped: boolean }[] }
export interface SwapExpected { total: number; dueAmount: number; waiting: number }
export interface WrongColourCandidate { itemId: string; orderId: string; name: string | null; orderedAt: string; qty: number; unitPrice: number; blocked: string | null; version: string }
export interface WrongColourPick { orderId: string; itemId: string; version: string; qty: number; price?: "ORIGINAL" | "NEW" }
export interface WrongColourResult { done: string[]; failed: { itemId: string; name: string | null; message: string }[] }
export interface WrongColourPreview { rows: { itemId: string; orderId: string; outcome: OrderSwapPreview }[]; failed: WrongColourResult["failed"] }
export interface OrderEditRequestLine { itemId?: string; productId?: string; selections?: Record<string, string>; qty: number }

// --- Архив: устгасан бичлэгийг ч агуулсан бүрэн түүх ---

export interface ArchiveItem {
  id: string;
  roundId: string;
  productId: string;
  name: string;
  selections?: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
  unitPrice: number;
  total: number;
  cancelled: boolean;
  cancelReason: string | null;
}

export interface ArchiveOrder {
  id: string;
  code: string;
  status: OrderStatus;
  statusLabel: string;
  createdAt: string;
  /** Захиалгыг устгасан ч архивт үлдэнэ. */
  deleted: boolean;
  customer: { id: string; name: string | null; phone: string };
  subtotal: number;
  paidAmount: number;
  refundedAmount: number;
  dueAmount: number;
  paymentState: PaymentState;
  batch: { id: string; name: string } | null;
  items: ArchiveItem[];
}

export interface ArchiveCalendar {
  year: number;
  month: number;
  days: { date: string; orders: number; revenue: number }[];
  total: number;
}

/** GET /admin/returns/calendar — захиалгын мөрөөр буцаасан өдрүүд. */
export interface ReturnsCalendar {
  year: number;
  month: number;
  days: {
    date: string;
    qty: number;
    itemCount: number;
    customerCount: number;
  }[];
}

/** GET /admin/returns — сонгосон өдрүүдийн нэгтгэл. */
export interface ReturnsList {
  days: string[];
  products: ReturnProduct[];
  payouts: ReturnPayout[];
  summary: {
    qty: number;
    amount: number;
    productCount: number;
    customerCount: number;
    unpaidCustomerCount?: number;
  };
}

export interface ReturnProduct {
  productId: string;
  name: string;
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
  amount: number;
  orderCount: number;
  customerCount: number;
}

export interface ReturnPayout {
  customerId: string;
  name: string | null;
  phone: string | null;
  email: string | null;
  /** Туслах админд сервер илгээдэггүй. */
  bankName?: string;
  bankAccountNumber?: string;
  bankAccountName?: string;
  /** Одоо шилжүүлэх дүн. Бүгд шилжсэн бол нийт дүн. */
  amount: number;
  /** Өмнө нь шилжүүлсэн гэж баталгаажуулсан дүн. */
  paidAmount: number;
  qty: number;
  /** Буцаасан бараанууд. */
  goods: string[];
  /** Бүгдийг нь шилжүүлснийг админ баталгаажуулсан. */
  paid: boolean;
  paidAt: string | null;
}

export interface ArchiveDay {
  date: string;
  summary: {
    orderCount: number;
    customerCount: number;
    qty: number;
    revenue: number;
    cancelledCount: number;
  };
  orders: ArchiveOrder[];
}

export interface ArchiveProduct {
  product: {
    id: string;
    name: string;
    category: string | null;
    images: string[];
    deleted: boolean;
    createdAt: string;
  };
  rounds: {
    id: string;
    roundNo: number;
    status: ProductStatus;
    deleted: boolean;
    sellPrice: number;
    costPrice: number;
    closeAt: string | null;
    createdAt: string;
    customerCount: number;
    qty: number;
    revenue: number;
  }[];
  summary: {
    roundCount: number;
    customerCount: number;
    orderCount: number;
    qty: number;
    revenue: number;
    profit: number;
  };
  buyers: (ArchiveItem & {
    roundNo: number | null;
    orderId: string;
    code: string;
    status: OrderStatus;
    statusLabel: string;
    orderDeleted: boolean;
    createdAt: string;
    customer: { id: string; name: string | null; phone: string };
  })[];
}

export interface ArchiveCustomer {
  customer: {
    id: string;
    name: string | null;
    phone: string;
    district: string | null;
    khoroo: string | null;
    addressText: string | null;
    createdAt: string;
  };
  summary: {
    orderCount: number;
    cancelledCount: number;
    qty: number;
    spent: number;
    dueTotal: number;
    firstOrderAt: string | null;
    lastOrderAt: string | null;
  };
  topProducts: {
    productId: string;
    name: string;
    qty: number;
    total: number;
  }[];
  orders: ArchiveOrder[];
}

export interface ArchiveSearch {
  products: {
    id: string;
    name: string;
    image: string | null;
    deleted: boolean;
    roundCount: number;
  }[];
  customers: {
    id: string;
    name: string | null;
    phone: string;
    orderCount: number;
  }[];
}
