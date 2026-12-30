import type { AuditLog } from "@/types";

/** Серверийн үйлдлийн нэр бүр (backend/src дахь `audit(...)`). Танихгүйг нь «өөрчилсөн» гэнэ, код харуулахгүй. */
const ACTIONS: Record<string, string> = {
  CREATE: "үүсгэсэн", ROUND_CREATE: "гаргалт үүсгэсэн", UPDATE: "зассан", UPDATE_IMAGES: "зураг солисон", UPDATE_CARGO_FEES: "каргоны үнэ өөрчилсөн", UPDATE_ORDERS: "захиалга өөрчилсөн",
  DELETE: "устгасан", SOFT_DELETE: "устгасан", BULK_DELETE: "олныг устгасан", HARD_DELETE: "бүрмөсөн устгасан", RESTORE: "сэргээсэн",
  STATUS_CHANGE: "төлөв сольсон", BULK_STATUS: "төлөв сольсон", STATUS_REVERT: "төлөв буцаасан", REVERT: "буцаасан", ADVANCE: "дараагийн шатанд шилжүүлсэн", AUTO_CLOSE: "хугацаа нь дуусаж хаагдсан",
  HANDOVER: "хүлээлгэн өгсөн", HANDOVER_PARTIAL: "зарим барааг хүлээлгэн өгсөн", FULFILMENT: "авах арга сонгосон", ITEM_CANCEL: "бараа цуцалсан", ITEM_CANCELLED: "бараа цуцалсан",
  PAYMENT_RECORDED: "төлбөр бүртгэсэн", REFUND_RECORDED: "буцаалт бүртгэсэн", PAYMENT_CORRECTED: "буруу бүртгэсэн төлбөрийг залруулсан",
  PAYMENT: "төлбөр бүртгэсэн", REFUND: "буцаалт хийсэн", PAY_METHOD: "төлбөрийн хэлбэр сольсон", PAYMENT_ALERT_RESOLVED: "шалгах төлбөрийг хаасан", QPAY_PAID: "QPay төлбөр орсон", QPAY_INVOICE: "QPay нэхэмжлэл үүсгэсэн", QPAY_INVOICE_CANCELLED: "QPay нэхэмжлэл цуцалсан",
  ORDER_SWAP: "бараа сольсон", BATCH_ARRIVAL: "ирсэн тоо бүртгэсэн", BATCH_PRODUCT_LINK: "багцад бараа холбосон", BATCH_SHIP: "замд болгосон", BATCH_SHIP_UNDO: "замд болгосныг буцаасан", BATCH_PRODUCT_REMOVE: "багцаас бараа хассан", BATCH_OMIT: "багцаас хассан", BATCH_REINSTATE: "багцад буцааж оруулсан",
  STORAGE_FEE_ACCRUED: "хадгалалтын хураамж нэмсэн", CARGO_FEE_SYNCED: "каргоны дүн шинэчилсэн", STOCK_SHORTFALL: "үлдэгдэл дутсан", STOCK_CONSUME_LATE: "үлдэгдэл хассан", EXPIRED_HOLD_RELEASE: "нөөцөлсөн барааг чөлөөлсөн", READY_TRANSFER: "бэлэн бараанд шилжүүлсэн",
  ARRIVAL_SMS: "ирсэн SMS илгээсэн", LEASING_SCHEDULE_SMS: "төлөлтийн SMS илгээсэн", LEASING_PAY_SMS: "төлөлтийн SMS илгээсэн", LEASING_CUSTOM_SMS: "SMS илгээсэн", SMS_DELIVERY_CHECK: "SMS хүрсэн эсэхийг шалгасан",
  AUTH_ADMIN_PHONE_ADD: "нэвтрэх утас нэмсэн", AUTH_LOGOUT: "гарсан", AUTH_PHONE_LOGIN: "нэвтэрсэн", AUTH_WORKSPACE_LOGIN: "нэвтэрсэн", AUTH_WORKSPACE_REVOKE: "бүх төхөөрөмжөөс гаргасан",
  ITGEL_SETTLEMENT_CREATE: "лизингийн тооцоо үүсгэсэн", ITGEL_SETTLEMENT_ASSIGN_OWNER: "тооцооны хариуцагч сольсон", ITGEL_PAYMENT_CREATE: "тооцооны төлбөр бүртгэсэн", ITGEL_PAYMENT_CONFIRMED: "тооцооны төлбөр баталсан", ITGEL_PAYMENT_REJECTED: "тооцооны төлбөр буцаасан", ITGEL_INVOICE_CANCELLED: "тооцооны нэхэмжлэл цуцалсан", ITGEL_INVOICE_CREATE_FAILED: "тооцооны нэхэмжлэл үүсээгүй",
  STALE_ORDERS_REPORT: "удаан хүлээсэн захиалгын тайлан гаргасан",
};
const ENTITIES: Record<string, string> = {
  Order: "Захиалга", OrderItem: "Захиалгын бараа", Product: "Бараа", ProductRound: "Гаргалт", Category: "Ангилал", OptionType: "Барааны төрөл", Batch: "Багц", Setting: "Тохиргоо", Ad: "Зар", Delivery: "Хүргэлт", Payment: "Төлбөр", AdminUser: "Ажилтан", Customer: "Хэрэглэгч",
  Sms: "SMS", SmsDispatch: "SMS", RefundPayout: "Буцаалт", MoneyException: "Шалгах төлбөр", ItgelSettlementPayment: "Лизингийн тооцоо", ItgelSettlement: "Лизингийн тооцоо",
};

/** Бичлэгт хадгалсан барааны, ангиллын нэр. Захиалгын дотоод кодыг харуулахгүй. */
function nameIn(value: unknown): string {
  const record = (value ?? {}) as Record<string, unknown>;
  const name = [record.name, record.title].find((text) => typeof text === "string" && text.trim());
  return typeof name === "string" ? name.trim() : "";
}

export function historyLine(log: AuditLog, staff: { id: string; name: string }[]): { who: string; what: string } {
  const [kind, id] = log.actor.split(":");
  const who = kind === "admin" ? staff.find((row) => row.id === id)?.name || "Админ" : kind === "customer" ? "Хэрэглэгч" : "Систем";
  const name = log.entity === "Setting" ? "" : nameIn(log.after) || nameIn(log.before);
  return { who, what: `${ENTITIES[log.entity] ?? "Бичлэг"}${name ? ` ${name}` : ""}: ${ACTIONS[log.action] ?? "өөрчилсөн"}` };
}
