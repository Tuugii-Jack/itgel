import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { checkoutOrderCodes, forgetCheckoutOrder, patchCheckoutDraft, readCheckoutDraft, rememberCheckoutOrder } from "@/lib/checkoutDraft";
import { checkoutIdempotencyKey, clearCheckoutIdempotencyKey } from "@/lib/checkoutIdempotency";
import { deferEffect } from "@/lib/deferEffect";
import { selectionValues } from "@/lib/options";
import { useSession } from "@/lib/session";
import { useNavigate } from "@/lib/useNavigate";
import type { PublicOrder } from "@/types";
import { changedPricesOf, lostOrderOf, missingOptionOf, orderItems, overStock, ownHoldOf } from "./orderRequest";
import { sameAsCart } from "./orderState";
import { useSettleOrder } from "./useSettleOrder";

/** `order` — сагсаар захиалах. `new` — төлөөгүй захиалга байсан ч шинээр. `pay` — төлөөгүй захиалгаа төлөх. */
export type CheckoutIntent = "order" | "new" | "pay";
export type CheckoutNote = { tone: "danger" | "warn"; text: string; orderCode?: string };
type Checked = { unpaid: PublicOrder[]; placed: string[]; cancelled: string[] };

/**
 * Сагсаас захиалга үүсгэж, төлбөрийн хуудас руу оруулна. Захиалга давхардуулахгүй дүрэм:
 * - Давтан даралтыг `inFlight` хаана.
 * - Түлхүүр эхний оролдлогоос серверийн хариу хүртэл нэг: хариу нь тасарсан хүсэлтийг давтахад өмнөх захиалга буцна.
 * - Үүссэн захиалгыг санаж, дараагийн даралт бүрийн өмнө төлөвийг нь серверээс асууна. Төлөөгүй, сагс нь ижил бол
 *   тэр захиалгаараа үргэлжилнэ. Сагс нь өөрчлөгдсөн бол хүн өөрөө сонгоно: бид юу ч цуцлахгүй.
 */
export function useCheckout(refreshCart: () => void) {
  const cart = useCart();
  const { me } = useSession();
  const navigate = useNavigate();
  const settle = useSettleOrder({ keepForm: true });
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<CheckoutNote | null>(null);
  const [unpaid, setUnpaid] = useState<PublicOrder[]>([]);
  const customerId = me?.id;
  const [checkedFor, setCheckedFor] = useState<string | undefined>();

  const canChooseLeasing = cart.lines.some((line) => line.ownerKind !== "LEASING");

  /** Санасан захиалгуудын төлөвийг серверээс асууна. Санасан зүйлгүй бол хүсэлт гарахгүй. */
  const check = useCallback(async (): Promise<Checked> => {
    const result: Checked = { unpaid: [], placed: [], cancelled: [] };
    if (!customerId) return result;
    const { pendingOrderCode, pendingAlso } = readCheckoutDraft(customerId);
    const codes = [pendingOrderCode, ...pendingAlso].filter(Boolean);
    const orders = await Promise.all(codes.map((code) => api.order(code).catch((e: unknown) => {
      // Хугацаа нь дууссан захиалга устсан байж болно.
      if (!(e instanceof ApiError) || e.status !== 404) throw e;
      forgetCheckoutOrder(customerId, code);
      result.cancelled.push(code);
      return null;
    })));
    for (const order of orders) {
      if (!order) continue;
      const placement = settle(order);
      if (placement === "unpaid") result.unpaid.push(order);
      else result[placement].push(order.code);
    }
    setUnpaid(result.unpaid);
    return result;
  }, [customerId, settle]);

  useEffect(() => {
    if (!customerId || !cart.ready) return;
    // Амжилтгүй бол товч дарахад дахин асууна.
    return deferEffect(() => void check().catch(() => undefined).finally(() => setCheckedFor(customerId)));
  }, [customerId, cart.ready, check]);

  /** Төлбөрийн хуудас нээгдтэл дарсан товч хүлээнэ. */
  const goToPayment = async ([code, ...also]: string[]): Promise<true> => {
    await navigate(also.length ? `/success/${code}?also=${also.join(",")}` : `/success/${code}`);
    return true;
  };

  const payUnpaid = async (orders: PublicOrder[], leasing: boolean | null): Promise<true> => {
    // Лизингийн эзний бэлэн барааны захиалгад хэлбэр сонгодоггүй; мөнгө орсон бол солихгүй.
    const order = orders.find((row) => row.payeeKind !== "LEASING" || row.isLeasing);
    if (order && leasing !== null && Boolean(order.isLeasing) !== leasing && order.paidAmount - order.refundedAmount <= 0) {
      await api.setOrderPayMethod(order.code, { leasing });
    }
    return goToPayment(orders.map((row) => row.code));
  };

  const placedNote = (codes: string[]) =>
    setNote({ tone: "warn", text: `${codes.join(", ")} захиалга төлөгдсөн байна. Барааг нь сагснаас хаслаа.`, orderCode: codes[0] });

  /** `true` — төлбөрийн хуудас нээгдсэн. `false` — хүн дараагийн алхмаа сонгоно. */
  const create = async (customer: string, leasing: boolean): Promise<boolean> => {
    const blocked = cart.lines.find((line) => (line.unavailable && (line.type === "order" || line.noCombo)) || overStock(line));
    if (blocked) {
      setNote({ tone: "danger", text: blocked.noCombo
        ? `«${blocked.name}, ${selectionValues(blocked.selections, blocked.size, blocked.color)}» байхгүй болсон. Сагснаас хасаад өөр сонголт авна уу.`
        : blocked.unavailable
        ? `«${blocked.name}» барааны захиалга хаагдсан. Сагснаас хасна уу.`
        : `«${blocked.name}» ${blocked.stock} ширхэг үлдсэн. Тоог нь бууруулна уу.` });
      return false;
    }
    const body = { note: readCheckoutDraft(customer).note.trim() || undefined, leasing, items: orderItems(cart.lines) };
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const order = await api.createOrder(body, { idempotencyKey: checkoutIdempotencyKey() });
        const also = (order.splitOrders ?? []).map((row) => row.code).filter(Boolean);
        rememberCheckoutOrder(customer, order.code, also);
        clearCheckoutIdempotencyKey();
        return await goToPayment([order.code, ...also]);
      } catch (e) {
        const lost = lostOrderOf(e);
        if (!lost) throw e;
        clearCheckoutIdempotencyKey();
        // Түлхүүр нь аль хэдийн мэддэг захиалгынх: шинэ түлхүүрээр давтана.
        if (checkoutOrderCodes(readCheckoutDraft(customer)).includes(lost.code)) continue;
        rememberCheckoutOrder(customer, lost.code, lost.also);
        const found = await check();
        if (found.placed.length > 0) {
          placedNote(found.placed);
          return false;
        }
        if (found.unpaid.length === 0) continue;
        return sameAsCart(cart.lines, found.unpaid) ? payUnpaid(found.unpaid, leasing) : false;
      }
    }
    return false;
  };

  const run = async (customer: string, intent: CheckoutIntent, leasing: boolean | null): Promise<boolean> => {
    const now = await check();
    if (now.placed.length > 0) {
      if (intent === "pay") return goToPayment(now.placed);
      placedNote(now.placed);
      return false;
    }
    if (intent === "pay" && now.unpaid.length === 0) {
      setNote({ tone: "warn", text: `${now.cancelled.join(", ") || "Өмнөх"} захиалга цуцлагдсан байна. Шинээр захиалах бол дахин дарна уу.` });
      return false;
    }
    if (intent === "pay" || (intent === "order" && now.unpaid.length > 0 && sameAsCart(cart.lines, now.unpaid))) return payUnpaid(now.unpaid, leasing);
    if (intent === "order" && now.unpaid.length > 0) return false;
    return create(customer, leasing ?? false);
  };

  const submit = async (intent: CheckoutIntent, wantLeasing: boolean): Promise<void> => {
    if (inFlight.current || !customerId || cart.lines.length === 0) return;
    const leasing = canChooseLeasing ? wantLeasing : null;
    inFlight.current = true;
    setBusy(true);
    setNote(null);
    patchCheckoutDraft(customerId, { payMethod: leasing ? "leasing" : "qpay", step: "choose" });
    try {
      // Хуудас солигдож дуустал товч хүлээсэн хэвээр.
      if (await run(customerId, intent, leasing)) return;
    } catch (e) {
      explain(e);
    }
    inFlight.current = false;
    setBusy(false);
  };

  const explain = (e: unknown) => {
    const orderCode = ownHoldOf(e);
    if (orderCode) {
      setNote({ tone: "danger", orderCode, text: `Сагсан дахь бэлэн бараа төлөөгүй ${orderCode} захиалгад тань нөөцлөгдсөн. Тэр захиалгаа төлөөд, үлдсэн бараагаа тусад нь захиална уу.` });
      return;
    }
    // Зөвхөн дэлгэц дээрх үнийг шинэчилнэ. Шинэ дүнгээр захиалах эсэхийг хэрэглэгч дахин дарж шийднэ.
    const prices = changedPricesOf(e);
    if (prices.length > 0) cart.applyQuotes(prices);
    // Үлдэгдэл хүрэлцээгүй бол аль мөр болохыг сагсан дээр нь харуулна.
    else if (e instanceof ApiError && e.status === 409) refreshCart();
    const text = e instanceof ApiError ? e.message : "Захиалга үүсгэж чадсангүй.";
    setNote({ tone: "danger", text: [missingOptionOf(e), text].filter(Boolean).join(" ") });
  };

  return {
    busy,
    note,
    clearNote: () => setNote(null),
    canChooseLeasing,
    /** Төлөөгүй захиалгууд нь. Серверээс ирээгүй байхад `ready` = false. */
    unpaid,
    same: unpaid.length > 0 && sameAsCart(cart.lines, unpaid),
    ready: checkedFor === customerId,
    submit,
  };
}
