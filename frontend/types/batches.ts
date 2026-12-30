import type { BatchStage } from "./common";

export interface BatchSummary {
  id: string;
  name: string;
  stage: BatchStage;
  stageLabel: string;
  /** Захиалга авах эцсийн хугацаа — багцын бараануудын closeAt анхдагч. */
  deadline: string | null;
  closedAt: string | null;
  weightKg: number | null;
  etaFrom: string | null;
  etaTo: string | null;
  cargoRef?: string | null;
}

/** `waiting` — өмнөх SMS нь явсан эсэх тодорхойгүй. */
export type ArrivalSkipKind = "no_phone" | "already_sent" | "waiting" | "not_arrived" | "handed_over" | "closed";

/** Хэлэх захиалга, бараагаар нь. */
export type ArrivalSmsOrder = { id: string; goods: string; orderedAt: string };

/** Нэг хүн нэг мөр, нэг SMS. `orderId` — мөрийг сонгох дугаар: хэлэх захиалгуудын эхнийх. */
export interface ArrivalSmsPreviewRecipient {
  orderId: string;
  customerId: string;
  orders: ArrivalSmsOrder[];
  name: string | null;
  phone: string;
  text: string;
  chars?: number;
  segments?: number;
}

export interface ArrivalSmsPreview {
  sender?: string | null;
  channel?: "shop" | "leasing";
  /** Мессеж бэлэн загвараар явна: бичвэр засахгүй. */
  template?: boolean;
  /** Нэг SMS-ийн үнэ, ₮, НӨАТ-гүй. Мэдэгдэхгүй бол null. */
  priceEach?: number | null;
  /** Сүүлийн SMS үлдэгдэл дууссанаас унасан. */
  lowBalance?: boolean;
  recipients: ArrivalSmsPreviewRecipient[];
  /** status — сүүлийн мессежийн төлөв, самбар нээгдэхэд шинэчлэгдсэн. */
  skipped: { orderId: string; customerId: string; name: string | null; phone: string | null; orders: ArrivalSmsOrder[]; kind: ArrivalSkipKind; reason: string; status?: string | null; error?: string | null }[];
  previewToken?: string;
}

/** «Замд болгох» маягтын сонголт. */
export type AdminBatch = Pick<BatchSummary, "id" | "name" | "stage" | "etaFrom" | "etaTo">;
