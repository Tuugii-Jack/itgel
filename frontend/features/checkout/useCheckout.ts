import { useMemo, useRef, useState } from "react";
import { payHref } from "@/features/orders/lib/collect";
import { api, ApiError } from "@/lib/api";
import { useCart, type CartLine } from "@/lib/cart";
import { patchCheckoutDraft, readCheckoutDraft } from "@/lib/checkoutDraft";
import { checkoutIdempotencyKey } from "@/lib/checkoutIdempotency";
import { useSession } from "@/lib/session";
import { useNavigate } from "@/lib/useNavigate";
import { useAtStart } from "@/lib/useStarting";
import type { CartOrder } from "@/types";
import { changedPricesOf, lostOrderOf, missingOptionOf, orderItems, overStock, ownHoldOf } from "./orderRequest";
import { payable } from "./orderState";
import { isSkipped, mergeSaved, splitQty, type ShownLine } from "./savedLines";
import { useServerCart } from "./useServerCart";

export type CheckoutNote = { tone: "danger" | "warn"; text: string };
/** `shown` — дэлгэц дээр харсан «одоо төлөх» дүн. `switchTo` — хэлбэрээ өөрөө солисон бол төлөөгүй захиалгуудад нь ч хамаарна. */
type Pay = { leasing: boolean; switchTo: boolean | null; shown: number };

const MOVED = "Сагс өөрчлөгдсөн байна. Бараа, тоогоо шалгана уу.";
const CHANGED = "Сагс өөрчлөгдсөн байна. Бараа, дүнгээ шалгаад дахин дарна уу.";

/**
 * «QPay-ээр төлөх»: хөтчийн сагсан дахь бараагаар захиалга үүсгээд, бүх төлөөгүй захиалгатай нь хамт төлбөрийн хуудас руу оруулна.
 * - Давтан даралтыг `inFlight` хаана.
 * - Түлхүүр эхний оролдлогоос серверийн хариу хүртэл нэг: хариу нь тасарсан хүсэлтийг давтахад өмнөх захиалга буцна.
 * - Захиалга үүсмэгц бараа нь сагсны төлөөгүй захиалга болж шилжинэ: төлөлгүй буцаад дахин дарахад шинэ захиалга үүсэхгүй.
 * - Харсан дүнгээс өөр дүн төлүүлэхгүй: өөрчлөгдсөн бол шинэ сагсыг харуулаад зогсоно.
 */
export function useCheckout(refreshCart: () => Promise<void>) {
  const cart = useCart();
  const { me } = useSession();
  const navigate = useNavigate();
  const customerId = me?.id;
  const server = useServerCart(customerId);
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<CheckoutNote | null>(null);
  const orders = server.orders ?? [];
  const lines = useMemo(() => mergeSaved(cart.lines, server.saved), [cart.lines, server.saved]);
  /** Өөрчилж байгаа төлөөгүй захиалга. */
  const [changing, setChanging] = useState<string | null>(null);
  /** Өөрчилсөн захиалга нь лизинг байсан: буцсан бараанд нь хэлбэр нь хэвээр. */
  const [wasLeasing, setWasLeasing] = useState(false);
  /** Тэмдэглэл захиалгаас буцаж ирсэн. */
  const [noteVersion, setNoteVersion] = useState(0);

  // Сагсанд байгаа барааны захиалга эхлэх мөчид үнэ, үлдэгдлийг нь дахин асууна: хуудсаа шинэчлэхгүйгээр захиалж болно.
  useAtStart(lines.flatMap((line) => (line.unavailable && line.startAt ? [line.startAt] : [])).sort()[0], async () => {
    await Promise.all([lines.some((line) => line.own > 0) && refreshCart(), customerId && server.load()]);
  });

  const problemOf = (lines: CartLine[]): string | null => {
    const line = lines.find((row) => !row.unavailable && overStock(row));
    return line ? `«${line.name}» ${line.stock} ширхэг үлдсэн. Тоог нь бууруулна уу.` : null;
  };

  const run = async (customer: string, { leasing, switchTo, shown }: Pay): Promise<boolean> => {
    // Захиалга нь хаагдсан бараа сагсандаа тайлбартай үлдэнэ, бусдыг нь захиалахад саад болохгүй.
    const buying = lines.filter((line) => !isSkipped(line));
    if (buying.length > 0) {
      const problem = problemOf(buying);
      if (problem) {
        setNote({ tone: "danger", text: problem });
        return false;
      }
      await server.settle();
      const cartLines = buying.flatMap((line) => (line.saved ? [line.saved] : []));
      const body = { note: readCheckoutDraft(customer).note.trim() || undefined, leasing, items: orderItems(buying), ...(cartLines.length > 0 && { cartLines }) };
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
    await navigate(payHref(list.map((order) => order.code)));
    return true;
  };

  const explain = async (e: unknown) => {
    // Сүлжээ тасарсан: захиалга нь үүссэн эсэхийг шууд асууна. Үүссэн бол бараа нь төлөөгүй захиалга болж харагдана.
    if (lines.length > 0 && !(e instanceof ApiError && e.status >= 400 && e.status < 500)) {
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
    if (e instanceof ApiError && e.status === 409) await server.load().catch(() => undefined);
    if (prices.length > 0) cart.applyQuotes(prices);
    // Үлдэгдэл хүрэлцээгүй бол аль мөр болохыг сагсан дээр нь харуулна.
    else if (e instanceof ApiError && e.status === 409) await refreshCart().catch(() => undefined);
    const text = e instanceof ApiError ? e.message : "Захиалга үүсгэж чадсангүй.";
    setNote({ tone: "danger", text: [missingOptionOf(e), text].filter(Boolean).join(" ") });
  };

  const submit = async (pay: Pay): Promise<void> => {
    if (inFlight.current || !customerId || (lines.length === 0 && orders.length === 0)) return;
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

  /** Төлөөгүй захиалгын нэг барааг хасна (0), тоог нь солино: сервер QR-ыг нь хааж байж захиалгыг цуцалж, үлдсэн барааг сагсанд буцаана. */
  const change = async (order: CartOrder, itemId: string, qty: number): Promise<void> => {
    if (inFlight.current || !customerId) return;
    inFlight.current = true;
    setChanging(order.code);
    setNote(null);
    try {
      const { changed, note: written } = await api.changeCartOrder(order.code, { itemId, qty });
      if (!changed) setNote({ tone: "warn", text: MOVED });
      if (order.isLeasing) setWasLeasing(true);
      if (written && !readCheckoutDraft(customerId).note.trim()) {
        patchCheckoutDraft(customerId, { note: written });
        setNoteVersion((n) => n + 1);
      }
    } catch (e) {
      setNote({ tone: "warn", text: e instanceof ApiError ? e.message : "Өөрчилж чадсангүй. Дахин оролдоно уу." });
    }
    // Хариу нь тасарсан ч сагс серверийнхээ байдлаар гарна: бараа алга болохгүй, давхардахгүй.
    await server.load().catch(() => undefined);
    inFlight.current = false;
    setChanging(null);
  };

  const setQty = (line: ShownLine, qty: number): void => {
    setNote(null);
    // Зөвхөн энэ хөтчийнх: нөгөө цонхонд хассан мөрийг буцааж нэмэхгүй.
    if (!line.saved) return qty > 0 ? cart.setQty(line, qty) : cart.remove(line);
    const next = splitQty(line, qty);
    if (next.own !== line.own) cart.put(line, next.own);
    if (next.saved !== null) {
      const lost = (text: string) => { setNote({ tone: "warn", text }); void server.load().catch(() => undefined); };
      server.setSaved(line.saved.id, next.saved).then(
        (found) => { if (!found) lost(MOVED); },
        (e: unknown) => lost(e instanceof ApiError ? e.message : "Хадгалж чадсангүй. Дахин оролдоно уу."),
      );
    }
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
    lines,
    setQty,
    removeLine: (line: ShownLine) => setQty(line, 0),
    change,
    changing,
    wasLeasing,
    noteVersion,
    canChooseLeasing: lines.some((line) => line.ownerKind !== "LEASING" && !isSkipped(line)) || payable(orders).some((order) => order.canSwitch),
    orders,
    /** Төлөөгүй захиалгууд нь ирээгүй байхад хоосон гэж хэлэхгүй. */
    loaded: !customerId || server.orders !== null,
    loadError: server.orders === null ? server.error : null,
    reload: () => server.load().catch(() => undefined),
    submit,
    remove,
  };
}
