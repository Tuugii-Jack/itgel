import { useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useCart, type CartLine } from "@/lib/cart";
import { patchCheckoutDraft, readCheckoutDraft } from "@/lib/checkoutDraft";
import { checkoutIdempotencyKey } from "@/lib/checkoutIdempotency";
import { selectionValues } from "@/lib/options";
import { useSession } from "@/lib/session";
import { useNavigate } from "@/lib/useNavigate";
import type { CartOrder } from "@/types";
import { changedPricesOf, lostOrderOf, missingOptionOf, orderItems, overStock, ownHoldOf } from "./orderRequest";
import { payable } from "./orderState";
import { useServerCart } from "./useServerCart";

export type CheckoutNote = { tone: "danger" | "warn"; text: string };
/** `shown` — дэлгэц дээр харсан «одоо төлөх» дүн. `switchTo` — хэлбэрээ өөрөө солисон бол төлөөгүй захиалгуудад нь ч хамаарна. */
type Pay = { leasing: boolean; switchTo: boolean | null; shown: number };

const CHANGED = "Сагс өөрчлөгдсөн байна. Бараа, дүнгээ шалгаад дахин дарна уу.";

/**
 * «QPay-ээр төлөх»: хөтчийн сагсан дахь бараагаар захиалга үүсгээд, бүх төлөөгүй захиалгатай нь хамт төлбөрийн хуудас руу оруулна.
 * - Давтан даралтыг `inFlight` хаана.
 * - Түлхүүр эхний оролдлогоос серверийн хариу хүртэл нэг: хариу нь тасарсан хүсэлтийг давтахад өмнөх захиалга буцна.
 * - Захиалга үүсмэгц бараа нь сагсны төлөөгүй захиалга болж шилжинэ: төлөлгүй буцаад дахин дарахад шинэ захиалга үүсэхгүй.
 * - Харсан дүнгээс өөр дүн төлүүлэхгүй: өөрчлөгдсөн бол шинэ сагсыг харуулаад зогсоно.
 */
export function useCheckout(refreshCart: () => void) {
  const cart = useCart();
  const { me } = useSession();
  const navigate = useNavigate();
  const customerId = me?.id;
  const server = useServerCart(customerId);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<CheckoutNote | null>(null);
  const orders = server.orders ?? [];

  const problemOf = (lines: CartLine[]): string | null => {
    const line = lines.find((row) => (row.unavailable && (row.type === "order" || row.noCombo)) || overStock(row));
    if (!line) return null;
    if (line.noCombo) return `«${line.name}, ${selectionValues(line.selections, line.size, line.color)}» байхгүй болсон. Сагснаас хасаад өөр сонголт авна уу.`;
    return line.unavailable ? `«${line.name}» барааны захиалга хаагдсан. Сагснаас хасна уу.` : `«${line.name}» ${line.stock} ширхэг үлдсэн. Тоог нь бууруулна уу.`;
  };

  const run = async (customer: string, { leasing, switchTo, shown }: Pay): Promise<boolean> => {
    if (cart.lines.length > 0) {
      const problem = problemOf(cart.lines);
      if (problem) {
        setNote({ tone: "danger", text: problem });
        return false;
      }
      const body = { note: readCheckoutDraft(customer).note.trim() || undefined, leasing, items: orderItems(cart.lines) };
      await api.createOrder(body, { idempotencyKey: checkoutIdempotencyKey() });
      // Тэмдэглэл нь энэ захиалгад явсан: дараагийн сагсанд үлдэхгүй.
      patchCheckoutDraft(customer, { note: "" });
    }
    // Дөнгөж үүссэн захиалгын барааг түлхүүрээр нь таньж хөтчийн сагснаас хасаад, төлөөгүй захиалга болгож харуулна.
    let now = (await server.load()).orders;
    const switching = switchTo === null ? [] : payable(now).filter((order) => order.canSwitch && order.isLeasing !== switchTo);
    for (const order of switching) await api.setOrderPayMethod(order.code, { leasing: switchTo! });
    if (switching.length > 0) now = (await server.load()).orders;
    patchCheckoutDraft(customer, { payMethod: null });
    const list = payable(now);
    if (list.length === 0 || list.reduce((sum, order) => sum + order.payAmount, 0) !== shown) {
      setNote({ tone: "warn", text: now.length === 0 ? "Энэ барааны төлбөр орсон, эсвэл захиалга цуцлагдсан байна. «Миний захиалга»-аас харна уу." : CHANGED });
      return false;
    }
    const [first, ...also] = list.map((order) => order.code);
    await navigate(also.length ? `/success/${first}?also=${also.join(",")}` : `/success/${first}`);
    return true;
  };

  const explain = async (e: unknown) => {
    // Сүлжээ тасарсан: захиалга нь үүссэн эсэхийг шууд асууна. Үүссэн бол бараа нь төлөөгүй захиалга болж харагдана.
    if (cart.lines.length > 0 && !(e instanceof ApiError && e.status >= 400 && e.status < 500)) {
      const { found } = await server.load().catch(() => ({ found: false }));
      if (found) return setNote({ tone: "warn", text: "Захиалга тань үүссэн байна. Дахин дарж төлбөрөө төлнө үү." });
    }
    if (lostOrderOf(e)) {
      // Хариу нь тасарсан хүсэлт захиалга үүсгэчихсэн, тэр хооронд сагс нь өөрчлөгдсөн: тэр захиалгыг нь харуулна.
      await server.load().catch(() => undefined);
      setNote({ tone: "warn", text: "Өмнөх хүсэлтээр захиалга тань үүссэн байсан. Бараа, дүнгээ шалгаад дахин дарна уу." });
      return;
    }
    if (ownHoldOf(e)) {
      setNote({ tone: "danger", text: `${(e as ApiError).message} Энэ мөрийг хасаад төлнө үү.` });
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

  const submit = async (pay: Pay): Promise<void> => {
    if (inFlight.current || !customerId || (cart.lines.length === 0 && orders.length === 0)) return;
    inFlight.current = true;
    setBusy(true);
    setNote(null);
    try {
      // Хуудас солигдож дуустал товч хүлээсэн хэвээр.
      if (await run(customerId, pay)) return;
    } catch (e) {
      await explain(e);
    }
    inFlight.current = false;
    setBusy(false);
  };

  /** Төлөөгүй захиалгыг сагснаас хасна: сервер QR-ыг нь хааж байж цуцална. Төлөгдчихсөн бол хасахгүй. */
  const remove = async (order: CartOrder): Promise<void> => {
    if (inFlight.current) return;
    setNote(null);
    try {
      await api.removeCartOrder(order.code);
    } catch (e) {
      setNote({ tone: "warn", text: e instanceof ApiError ? e.message : "Хасаж чадсангүй. Дахин оролдоно уу." });
    }
    await server.load().catch(() => undefined);
  };

  return {
    busy,
    note,
    clearNote: () => setNote(null),
    canChooseLeasing: cart.lines.some((line) => line.ownerKind !== "LEASING") || payable(orders).some((order) => order.canSwitch),
    orders,
    /** Төлөөгүй захиалгууд нь ирээгүй байхад хоосон гэж хэлэхгүй. */
    loaded: !customerId || server.orders !== null,
    loadError: server.orders === null ? server.error : null,
    reload: () => server.load().catch(() => undefined),
    submit,
    remove,
  };
}
