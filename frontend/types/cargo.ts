/** «Ачаа»: Хэвлэх, Замд, Ирсэн. SMS нь хүнээр. */
export type CargoStage = "print" | "transit" | "arrived";

/** Өдрийн хаалттай мөр. Бараа нь нээхэд л татагдана. `day` хоосон бол огноо нь бүртгэгдээгүй. */
export interface CargoDay { day: string | null; goods: { id: string; qty: number; /** «Бараагаар»: барааны дүн. */ total?: number }[]; images: string[] }

export interface CargoVariant { selections: Record<string, string>; ordered: number; arrived: number; waiting: number; /** Сүүлийн үнэ. Тавигдаагүй бол `null`. */ cargoFee: number | null }

export interface TransitGood {
  id: string; roundId: string; name: string; image: string | null; shippedAt: string;
  ordered: number; arrived: number; waiting: number; people: number; variants: CargoVariant[];
}

/** Нэг ирэлтийн нэг бараа. `ARRIVAL` л буцаагдана: `SWAP` — солилтоор орсон, `OLD` — ирэлтийн бүртгэлээс өмнөх. */
export interface ArrivedGood {
  id: string; roundId: string; groupId: string | null; name: string; image: string | null; at: string | null; by: string | null;
  qty: number; people: number; source: "ARRIVAL" | "SWAP" | "OLD"; variants: { selections: Record<string, string>; qty: number; cargoFee: number }[];
}

export interface CargoShipment { id: string; createdAt: string; by: string | null; goods: number; pieces: number; left: number; undoneAt: string | null; /** Яагаад буцаахгүй. */ reason: string | null }

/** Мөрийн «…». */
export interface CargoGoodDetail {
  roundId: string; productId: string; batchId: string | null; name: string; image: string | null; cargoFee: number;
  variants: { key: string; selections: Record<string, string>; label: string; orderedQty: number; arrivedQty: number; remainingQty: number; handedOverQty?: number; cargoFee: number }[];
  notes: { id: string; kind: "DAMAGED" | "SHORT" | "EXCESS" | string; qty: number; note: string; selections: Record<string, string>; by: string | null; createdAt: string }[];
  arrivals: { groupId: string; at: string; by: string | null; qty: number | null; undoneAt: string | null; undoneBy: string | null }[];
  shipments: CargoShipment[];
  /** Тоо, карго зассан, бараа сольсон: хэн, хэзээ, яагаад. */
  changes: { id: string; at: string; by: string | null; title: string; lines: string[] }[];
}

export interface CargoShipped { shipmentId: string; goods: number; pieces: number }
export interface ReceiveLine { roundId: string; selections: Record<string, string>; seen: number; add: number; cargoFee: number | null }
export interface CargoReceived { groupId: string; goods: number; pieces: number; people: number }
export interface ArrivalUndone { goods: number; pieces: number; /** SMS нь явчихсан хүн. */ told: number; already: boolean }

/** `none` — огт яваагүй, `new` — шинэ бараанд нь яваагүй, `sent` — хэлсэн, `waiting` — явсан эсэх нь тодорхойгүй. */
export type CargoSmsState = "none" | "new" | "sent" | "waiting" | "no_phone";
/** Ирсэн бараагаа аваагүй хүн, нэг хүн нэг мөр. */
export interface CargoPerson {
  id: string; name: string | null; phone: string | null; names: string[]; images: string[]; pieces: number;
  since: string | null; day: string | null; sms: CargoSmsState; smsAt: string | null; smsFailed: boolean;
  freeDaysLeft: number | null; storageDue: number; delivery: boolean;
}

export interface ArrivalSmsSent {
  sent: number; skipped: number; pending?: number; delivered?: number; unknown?: number; unsent?: number;
  /** Энэ хүсэлтээр хасагдсан дүн, ₮. Үнэ нь мэдэгдэхгүй бол null. */
  spent?: number | null;
  /** Үйлчилгээ зогссон шалтгаан. Үлдсэнийг илгээхгүй. */
  stopped?: string | null;
  failed: { orderId: string; name: string | null; phone: string | null; error: string }[];
}
