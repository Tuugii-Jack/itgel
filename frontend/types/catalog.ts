import type { BatchStage, InventoryOwnerKind, OrderStatus, PaymentState, ProductStatus } from "./common";
import type { BankAccount } from "./payments";

export interface Category {
  id: string;
  name: string;
  sortOrder: number;
  productCount: number;
}

export interface SizeChartRow {
  id?: string;
  size: string;
  heightRange: string;
  chestCm: string;
}

/** Барааны төрлийн бэлэн жагсаалтын нэг нэр. `id` байхгүй нь үндсэн нэр: хасахгүй. */
export interface OptionType { id: string | null; name: string }

/** Барааны сонголтын бүлэг — ж: Хэмжээ [S,M,L], Багтаамж [128GB]. */
export interface ProductOption {
  name: string;
  values: string[];
  /** Утга → түүний зураг (барааны `images`-ийн нэг). Зурагтай утгагүй бол байхгүй. */
  images?: Record<string, string>;
}

export interface OptionPrice {
  kind?: string;
  value?: string;
  /** Хослол — ж: { Материал: "A", Хэмжээ: "2cm" }. */
  selections?: Record<string, string>;
  price: number;
  sellPrice?: number;
  costPrice?: number;
}

/** Хослолын тохиргоо. Зөвхөн бөглөсөн нь ирнэ. */
export interface ProductCombo {
  selections: Record<string, string>;
  /** Шинэ гаргалтад санал болгох үнэ: зөвхөн админд. Гарсан гаргалтын үнэ `optionPrices`-д. */
  price?: number;
  image?: string;
  /** Ийм хослол огт байхгүй. «Дууссан» биш. */
  unavailable?: boolean;
}

/** Нэг хослол — ж: Хар + XL + Хөвөн. */
export interface SkuStock {
  selections: Record<string, string>;
  stock: number;
  /** Зөвхөн админд: нөөцөлснийг хассан, захиалж болох тоо. Хэрэглэгчид `stock` өөрөө энэ тоо. */
  available?: number;
}

/**
 * Хэрэглэгчийн API — costPrice энд хэзээ ч байхгүй.
 *
 * `id` нь ТОЙРГИЙН id: дэлгүүрт захиалагдах нэгж нь барааны нэг гаргалт.
 * Нэг барааг дахин гаргавал шинэ `id`-тай шинэ мөр үүснэ, харин `productId`
 * нь хэвээрээ — ингэж хуучин тойргийн үнэ, огноо хөндөгдөхгүй үлддэг.
 */
export interface Product {
  id: string;
  /** Барааны (загварын) id — тойргуудыг нэгтгэхэд. */
  productId: string;
  /** Хэддэх удаагийн гаргалт бэ. */
  roundNo: number;
  name: string;
  description: string | null;
  categoryId: string;
  category?: { id: string; name: string };
  price: number;
  /** Сонголтын үнэ ялгаатай бол хамгийн их. `price`-тай тэнцүү бол нэг үнэ. */
  priceMax?: number;
  /** Гаргалт дээрх сонголтын үнэ — хослол бүрт өөр байж болно. */
  optionPrices?: OptionPrice[];
  /** Бэлэн барааны хослол бүрийн үлдэгдэл. */
  skuStocks?: SkuStock[];
  stock: number;
  reserved?: number;
  available?: number;
  type: "order" | "ready";
  status: ProductStatus;
  closeAt: string | null;
  /** Урьдчилсан захиалга эхлэх цаг. Дэлгүүрт зөвхөн эхлэхээс өмнө ирнэ. Байхгүй бол шууд нээлттэй. */
  startAt?: string | null;
  leadMinDays: number;
  leadMaxDays: number;
  arriveFrom: string;
  arriveTo: string;
  images: string[];
  options: ProductOption[];
  combos?: ProductCombo[];
  /** Нийцүүлэлт — options-оос «Хэмжээ»/«Өнгө». */
  sizes: string[];
  colors: string[];
  sizeChart: SizeChartRow[];
  ownerKind?: InventoryOwnerKind;
  createdAt: string;
}

/** Админ талын нэг тойрог — үнэ, ашиг, төлөв энд байна. */
export interface AdminRound extends Omit<Product, "price"> {
  price: number;
  costPrice: number;
  sellPrice: number;
  profit: number;
  marginPercent: number;
  note: string | null;
  /** Аль ачааны багцад зориулж гаргасан бэ — null бол багцаас гадуур. */
  batchId: string | null;
  batch: {
    id: string;
    name: string;
    stage: BatchStage;
    stageLabel: string;
  } | null;
  /** Эхлэхээс өмнө дэлгүүрт цагтай нь харуулна. */
  showBeforeStart?: boolean;
  /** Энэ гаргалтыг хэдэн өөр хүн авсан бэ. */
  customerCount: number;
  /** Захиалсан ч төлөөгүй, хүчинтэй ширхэг. */
  unpaidQty?: number;
  /** Захиалагдсан нийт ширхэг (цуцлагдсаныг оруулаагүй). */
  orderedQty: number;
  updatedAt: string;
  deletedAt: string | null;
}

/** Нэг гаргалтыг хэн хэн авсан бэ — GET /admin/rounds/:id/orders. */
export interface RoundBuyer {
  orderId: string;
  code: string;
  status: OrderStatus;
  statusLabel: string;
  paymentState: PaymentState;
  dueAmount: number;
  paymentClaimedAt: string | null;
  createdAt: string;
  customer: {
    id: string;
    name: string | null;
    phone: string | null;
    email?: string | null;
  };
  selections: Record<string, string>;
  size: string | null;
  color: string | null;
  qty: number;
  unitPrice: number;
  total: number;
  cancelled: boolean;
  /** Төлсөн, эсвэл ADMIN оруулсан: нийлүүлэгч рүү захиалах тоонд орно. */
  ordered?: boolean;
  cancelReason: string | null;
}

export interface RoundOrders {
  round: {
    id: string;
    roundNo: number;
    productId: string;
    name: string;
    sellPrice: number;
    costPrice: number;
    status: ProductStatus;
    closeAt: string | null;
    createdAt?: string;
    closed?: boolean;
    daysOpen?: number | null;
    daysSinceClose?: number | null;
  };
  summary: {
    customerCount: number;
    orderCount: number;
    qty: number;
    revenue: number;
    profit: number;
    unpaidCount: number;
    /** Төлөөгүй ширхэг. `qty`-д ороогүй. */
    unpaidQty?: number;
    cancelledCount: number;
    byStatus: Partial<Record<OrderStatus, number>>;
    /** Нийлүүлэгч рүү захиалах жагсаалт — сонголтоор. */
    byVariant: {
      selections?: Record<string, string>;
      size: string | null;
      color: string | null;
      qty: number;
    }[];
    /** Хэмжээ, өнгө гэх мэт бүлэг бүрээр. */
    byKind?: { kind: string; rows: { value: string; qty: number }[] }[];
  };
  orders: RoundBuyer[];
}

/** «Бараагаар»-ын хэсэг: Захиалга авч байгаа, Замд гараагүй, Замд. */
export type RoundState = "open" | "waiting" | "transit";
/** «Замд болгох»-ын хариу. */
export interface ShipResult { shipmentId: string; batch: { id: string; name: string; etaFrom: string | null; etaTo: string | null }; rounds: number; pieces: number; orders: number }
export interface ShipRequest {
  /** Дэлгэцэд харагдсан, хэвлэсэн тоо: зөрвөл сервер юу ч өөрчлөхгүй. */
  rounds: { roundId: string; qty: number; variants: { selections: Record<string, string>; qty: number }[] }[];
  batchId?: string;
  name?: string;
  etaFrom?: string | null;
  etaTo?: string | null;
}
/** Хэвлэснээс хойш өөрчлөгдсөн тоо. */
export interface ShipChange { roundId: string; name: string; label: string; seen: number; now: number }

/** GET /admin/orders/by-product — захиалгыг бараагаар. */
export interface OrdersByProductRow {
  roundId: string;
  roundNo: number;
  productId: string;
  name: string;
  image: string | null;
  status: ProductStatus;
  /** Аль хэсэгт байна. `ready` бэлэн бараа, `arrived` бүрэн ирсэн. */
  state: RoundState | "ready" | "arrived";
  /** Орсон ачаа. */
  batch: { id: string; name: string; etaFrom: string | null; etaTo: string | null } | null;
  arrivedQty: number;
  leadMinDays: number;
  leadMaxDays: number;
  closed: boolean;
  closeAt: string | null;
  createdAt: string;
  daysOpen: number | null;
  daysSinceClose: number | null;
  sellPrice: number;
  customerCount: number;
  orderCount: number;
  qty: number;
  /** Төлөөгүй ширхэг. `qty`-д ороогүй. */
  unpaidQty?: number;
  revenue: number;
  byKind: { kind: string; rows: { value: string; qty: number }[] }[];
  byVariant: {
    selections: Record<string, string>;
    size: string | null;
    color: string | null;
    qty: number;
  }[];
}

export interface OrdersByProductDate {
  date: string;
  year: number;
  month: number;
  day: number;
  count: number;
}

/**
 * Барааны загвар — нэр, зураг, сонголт. Үнэ, төлөв нь тойрог дээр байна.
 */
export interface AdminProduct {
  id: string;
  name: string;
  description: string | null;
  categoryId: string;
  category?: { id: string; name: string };
  images: string[];
  options: ProductOption[];
  combos?: ProductCombo[];
  sizes: string[];
  colors: string[];
  sizeChart: SizeChartRow[];
  rounds: AdminRound[];
  roundCount: number;
  /** Одоо зарагдаж буй тойрог, байхгүй бол хамгийн сүүлийнх. */
  currentRound: AdminRound | null;
  ownerKind?: InventoryOwnerKind;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface Store {
  storeName: string;
  phone: string;
  address: string;
  workHours: string;
  facebookUrl: string;
  deliveryDistricts?: string[];
  /** Хүргэлтийн ачаалал ихтэй. */
  deliveryBusy?: boolean;
  deliveryFees: { district: string; fee: number }[];
  bank: BankAccount | null;
  /** QPay — enabled=flag, ready=credential бэлэн (код ирсний дараа). */
  qpay: { enabled: boolean; ready: boolean };
  /** Лизингийн тусдаа QPay account. */
  leasingQpay?: { enabled: boolean; ready: boolean };
  leasingBank?: BankAccount | null;
  /** Мөнгө ороогүй захиалга хэдэн цагийн дараа цуцлагдах. 0 = цуцлахгүй. */
  unpaidCancelHours: number;
  /** Тухайн барааны мөр бүтэн ирсэн өдрөөс үнэгүй хадгалах хоног. */
  storageFreeDays: number;
  /** Үнэгүй хоног дууссаны дараа олгоогүй үлдсэн ширхэгт хоног бүрийн хураамж ₮. 0 = унтраана. */
  storageFeePerDay: number;
  leasing?: {
    feeTiers: { minAmount: number; ratePercent: number }[];
    payGaps?: number[];
    choiceHint: string;
    termsTitle: string;
    termsBody: string;
  };
  leasingContact?: {
    name: string | null;
    phone: string | null;
    chatUrl: string | null;
  } | null;
}

export interface Ad {
  id: string;
  title: string;
  imageUrl: string;
  linkUrl: string | null;
}

export interface AdminAd extends Ad {
  isActive: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}
