const KEY = "itgel.checkout.draft";

export type CheckoutPayMethod = "qpay" | "leasing";
export type CheckoutStep = "choose" | "pay";

export type CheckoutDraft = {
  customerId: string;
  note: string;
  payMethod: CheckoutPayMethod | null;
  step: CheckoutStep;
  pendingOrderCode: string;
  pendingAlso: string[];
  /** Сагсаа өөрчлөөд шинээр захиалсан: өмнөх нь төлөгдөөгүй хэвээр. */
  earlier: string[];
};

const empty = (customerId = ""): CheckoutDraft => ({
  customerId,
  note: "",
  payMethod: null,
  step: "choose",
  pendingOrderCode: "",
  pendingAlso: [],
  earlier: [],
});

function storage(): Storage | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

function parsePayMethod(raw: unknown): CheckoutPayMethod | null {
  return raw === "qpay" || raw === "leasing" ? raw : null;
}

function parseStep(raw: unknown, payMethod: CheckoutPayMethod | null): CheckoutStep {
  return raw === "pay" && payMethod ? "pay" : "choose";
}

const parseCodes = (raw: unknown): string[] =>
  (Array.isArray(raw) ? raw.filter((code): code is string => typeof code === "string" && code.length > 0) : []);

export function readCheckoutDraft(customerId: string): CheckoutDraft {
  if (!customerId) return empty();
  try {
    const raw = storage()?.getItem(KEY);
    if (!raw) return empty(customerId);
    const v = JSON.parse(raw) as Partial<CheckoutDraft> & { leasing?: unknown };
    const storedId = typeof v.customerId === "string" ? v.customerId : "";
    if (!storedId || storedId !== customerId) return empty(customerId);
    const payMethod =
      parsePayMethod(v.payMethod) ??
      (v.leasing === true ? "leasing" : v.leasing === false ? "qpay" : null);
    return {
      customerId,
      note: typeof v.note === "string" ? v.note : "",
      payMethod,
      step: parseStep(v.step, payMethod),
      pendingOrderCode: typeof v.pendingOrderCode === "string" ? v.pendingOrderCode : "",
      pendingAlso: parseCodes(v.pendingAlso),
      earlier: parseCodes(v.earlier),
    };
  } catch {
    return empty(customerId);
  }
}

/** Сонголтгүй pay алхам руу орохыг зөвшөөрөхгүй. */
export function resolveCheckoutStep(draft: Pick<CheckoutDraft, "step" | "payMethod">): CheckoutStep {
  return draft.step === "pay" && draft.payMethod ? "pay" : "choose";
}

export function writeCheckoutDraft(draft: CheckoutDraft): void {
  storage()?.setItem(
    KEY,
    JSON.stringify({
      customerId: draft.customerId,
      note: draft.note,
      payMethod: draft.payMethod,
      step: resolveCheckoutStep(draft),
      pendingOrderCode: draft.pendingOrderCode,
      pendingAlso: draft.pendingAlso,
      earlier: draft.earlier,
    }),
  );
}

export function patchCheckoutDraft(customerId: string, patch: Partial<CheckoutDraft>): CheckoutDraft {
  const next = { ...readCheckoutDraft(customerId), ...patch, customerId };
  next.step = resolveCheckoutStep(next);
  writeCheckoutDraft(next);
  return next;
}

/** Сагснаас үүссэн захиалга. Өмнөх төлөөгүйг нь ч санана: хожим төлбөл барааг нь сагснаас хасна. */
export function rememberCheckoutOrder(customerId: string, code: string, also: string[] = []): void {
  const now = [code, ...also];
  patchCheckoutDraft(customerId, {
    pendingOrderCode: code,
    pendingAlso: also,
    earlier: checkoutOrderCodes(readCheckoutDraft(customerId)).filter((row) => !now.includes(row)).slice(0, 5),
  });
}

export const checkoutOrderCodes = (draft: CheckoutDraft): string[] =>
  [draft.pendingOrderCode, ...draft.pendingAlso, ...draft.earlier].filter(Boolean);

/** Дууссан захиалгыг мартана. Санаагүй захиалгад `false`: нэг захиалгыг хоёр удаа тооцохгүй. */
export function forgetCheckoutOrder(customerId: string, code: string): boolean {
  const draft = readCheckoutDraft(customerId);
  if (!checkoutOrderCodes(draft).includes(code)) return false;
  const [pendingOrderCode = "", ...pendingAlso] = [draft.pendingOrderCode, ...draft.pendingAlso].filter((row) => row && row !== code);
  patchCheckoutDraft(customerId, { pendingOrderCode, pendingAlso, earlier: draft.earlier.filter((row) => row !== code) });
  return true;
}

/** Төлөгдсөн захиалга. Төлөх зүйл үлдээгүй бол тэмдэглэл, төлбөрийн хэлбэр нь дараагийн захиалгад үлдэхгүй. */
export function finishCheckoutOrder(customerId: string, code: string): boolean {
  if (!forgetCheckoutOrder(customerId, code)) return false;
  if (!readCheckoutDraft(customerId).pendingOrderCode) patchCheckoutDraft(customerId, { note: "", payMethod: null });
  return true;
}

export function clearCheckoutDraft(): void {
  storage()?.removeItem(KEY);
}
