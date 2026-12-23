import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import { patchCheckoutDraft, readCheckoutDraft, type CheckoutDraft } from "@/lib/checkoutDraft";
import { checkoutIdempotencyKey, rotateCheckoutIdempotencyKey } from "@/lib/checkoutIdempotency";
import { useSession } from "@/lib/session";
import { useNavigate } from "@/lib/useNavigate";
import { changedPricesOf, isKeyReused, missingOptionOf, orderItems, overStock, unpaidOrderOf } from "./orderRequest";

/**
 * Сагсаас захиалга үүсгэж, төлбөрийн хуудас руу оруулна.
 *
 * Нэг сагс — нэг захиалга:
 * - Давтан даралтыг `inFlight` хаана.
 * - Хариу нь тасарсан хүсэлтийг ижил idempotency түлхүүрээр давтана: сервер өмнөх захиалгыг буцаана.
 * - Захиалга үүссэн бол кодыг нь `pendingOrderCode`-д санаж, төлөгдтөл шинээр үүсгэхгүй.
 */
export function useCheckout(refreshCart: () => void) {
  const cart = useCart();
  const { me } = useSession();
  const navigate = useNavigate();
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canChooseLeasing = cart.lines.some((line) => line.ownerKind !== "LEASING");

  /** Төлбөрийн хуудас нээгдтэл дарсан товч хүлээнэ. */
  const goToPayment = (code: string, extra: string[]) =>
    navigate(extra.length ? `/success/${code}?also=${extra.join(",")}` : `/success/${code}`);

  const createOrReuse = async (customerId: string, leasing: boolean): Promise<void> => {
    const remember = (patch: Partial<CheckoutDraft>) =>
      patchCheckoutDraft(customerId, { payMethod: leasing ? "leasing" : "qpay", step: "choose", ...patch });
    remember({});
    const draft = readCheckoutDraft(customerId);
    if (draft.pendingOrderCode) {
      await api.setOrderPayMethod(draft.pendingOrderCode, { leasing });
      return goToPayment(draft.pendingOrderCode, draft.pendingAlso);
    }
    try {
      const order = await api.createOrder(
        { note: draft.note.trim() || undefined, leasing, items: orderItems(cart.lines) },
        { idempotencyKey: checkoutIdempotencyKey() },
      );
      const pendingAlso = (order.splitOrders ?? []).map((row) => row.code).filter(Boolean);
      remember({ pendingOrderCode: order.code, pendingAlso });
      return goToPayment(order.code, pendingAlso);
    } catch (e) {
      if (!isKeyReused(e)) throw e;
      const known = await findUnpaid(leasing);
      if (!known) {
        rotateCheckoutIdempotencyKey();
        throw e;
      }
      remember({ pendingOrderCode: known, pendingAlso: [] });
      return goToPayment(known, []);
    }
  };

  const findUnpaid = async (leasing: boolean): Promise<string | null> => {
    try {
      const { data } = await api.myOrders();
      const order = unpaidOrderOf(Array.isArray(data) ? data : [], cart.lines);
      if (!order) return null;
      await api.setOrderPayMethod(order.code, { leasing });
      return order.code;
    } catch {
      return null;
    }
  };

  const placeOrder = async (wantLeasing: boolean): Promise<void> => {
    if (inFlight.current || !me || cart.lines.length === 0) return;
    const blocked = cart.lines.find((line) => line.unavailable || overStock(line));
    if (blocked) {
      setError(blocked.unavailable
        ? `«${blocked.name}» одоо авах боломжгүй. Сагснаас хасна уу.`
        : `«${blocked.name}» ${blocked.stock} ширхэг үлдсэн. Тоог нь бууруулна уу.`);
      return;
    }
    setError(null);
    inFlight.current = true;
    setBusy(true);
    try {
      await createOrReuse(me.id, canChooseLeasing && wantLeasing);
    } catch (e) {
      // Зөвхөн дэлгэц дээрх үнийг шинэчилнэ. Шинэ дүнгээр захиалах эсэхийг хэрэглэгч дахин дарж шийднэ.
      const prices = changedPricesOf(e);
      if (prices.length > 0) cart.applyQuotes(prices);
      // Үлдэгдэл хүрэлцээгүй бол аль мөр болохыг сагсан дээр нь харуулна.
      else if (e instanceof ApiError && e.status === 409) refreshCart();
      const message = e instanceof ApiError ? e.message : "Захиалга үүсгэж чадсангүй.";
      setError([missingOptionOf(e), message].filter(Boolean).join(" "));
      inFlight.current = false;
      setBusy(false);
    }
  };

  return { busy, error, clearError: () => setError(null), canChooseLeasing, placeOrder };
}
