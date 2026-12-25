"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  CART_LEGACY_KEY,
  CART_STORAGE_KEY,
  applyCartQuotes,
  keepShown,
  mergeCartLine,
  parseCartJson,
  sameCartLine,
  type CartLine,
  subtractOrdered,
  type CartQuote,
  type OrderedGoods,
} from "./cartParse";
import { doublePress } from "./doublePress";

export type { CartLine };

/**
 * Сагс зөвхөн браузерт хадгалагдана — backend дээр сагсны төлөв байхгүй.
 * Захиалга үүсгэх үед л сервер рүү явна.
 *
 * Нэг хөтчийн бүх цонхонд нэг сагс: өөрчлөлт бүр хадгалсан сүүлийн сагс дээр хийгдэж (`change`), нөгөө цонхных
 * `storage` event-ээр энд гарна. Дэлгэц дээрх хуулбарыг буцааж хадгалбал нөгөө цонхны өөрчлөлт алга болно.
 */
interface CartContext {
  lines: CartLine[];
  ready: boolean;
  count: number;
  subtotal: number;
  /** `false` — давхар даралт байсан тул нэмээгүй. */
  add: (line: CartLine) => boolean;
  setQty: (line: CartLine, qty: number) => void;
  remove: (line: CartLine) => void;
  applyQuotes: (quotes: CartQuote[]) => void;
  removeOrdered: (code: string, items: OrderedGoods[]) => void;
}

const Ctx = createContext<CartContext | null>(null);

type CartSnapshot = { lines: CartLine[]; ready: boolean };

const serverSnapshot: CartSnapshot = { lines: [], ready: false };
let snapshot: CartSnapshot = serverSnapshot;
const listeners = new Set<() => void>();

function emit(next: CartSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

/** Хадгалж чадахгүй хөтөч (private mode, зай дууссан): сагс энэ хуудасны санах ойд л байна. */
let memoryOnly = false;

function persist(lines: CartLine[]) {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(lines));
    memoryOnly = false;
  } catch {
    memoryOnly = true;
  }
}

function readStoredLines(): CartLine[] {
  try {
    const raw =
      window.localStorage.getItem(CART_STORAGE_KEY) ??
      window.localStorage.getItem(CART_LEGACY_KEY);
    return parseCartJson(raw);
  } catch {
    return [];
  }
}

function hydrateCart() {
  if (snapshot.ready) return;
  const lines = readStoredLines();
  persist(lines);
  emit({ lines, ready: true });
}

/** Бүх цонхны хамгийн сүүлийн сагс. */
function latestLines(): CartLine[] {
  if (memoryOnly) return snapshot.lines;
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    return raw === null ? snapshot.lines : keepShown(parseCartJson(raw), snapshot.lines);
  } catch {
    return snapshot.lines;
  }
}

function change(next: (latest: CartLine[]) => CartLine[]) {
  hydrateCart();
  const lines = next(latestLines());
  persist(lines);
  emit({ lines, ready: true });
}

/** Нөгөө цонхны өөрчлөлтийг харуулна. Буцааж хадгалахгүй: цонхнууд бие биеэ дарж бичихгүй. */
function watchOtherTabs(): () => void {
  const show = () => {
    if (snapshot.ready) emit({ lines: latestLines(), ready: true });
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === CART_STORAGE_KEY) show();
  };
  window.addEventListener("storage", onStorage);
  // Back/forward cache-аас сэргэсэн хуудас storage event авдаггүй.
  window.addEventListener("pageshow", show);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("pageshow", show);
  };
}

const SETTLED_KEY = "itgel.cart.settled";

/**
 * Энэ захиалгын барааг сагснаас анх удаа хасаж байна уу. Хуулбарласан цонхнууд нэг захиалгыг тус тусдаа санадаг:
 * хоёулаа хасвал дараа нь нэмсэн бараа ч алга болно.
 */
function settleOnce(code: string): boolean {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(SETTLED_KEY) ?? "[]");
    const codes = Array.isArray(raw) ? raw : [];
    if (codes.includes(code)) return false;
    window.localStorage.setItem(SETTLED_KEY, JSON.stringify([code, ...codes].slice(0, 20)));
  } catch {
    /* Хадгалж чадахгүй бол цонх бүр өөрийн сагстай. */
  }
  return true;
}

function subscribeCart(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getCartSnapshot() {
  return snapshot;
}

function getServerCartSnapshot() {
  return serverSnapshot;
}

const repeated = doublePress();

export function CartProvider({ children }: { children: ReactNode }) {
  const { lines, ready } = useSyncExternalStore(
    subscribeCart,
    getCartSnapshot,
    getServerCartSnapshot,
  );

  useEffect(() => {
    hydrateCart();
    return watchOtherTabs();
  }, []);

  const add = useCallback((line: CartLine) => {
    if (repeated(`${line.productId} ${JSON.stringify(line.selections)} ${line.qty}`)) return false;
    change((latest) => mergeCartLine(latest, line));
    return true;
  }, []);

  const setQty = useCallback((target: CartLine, qty: number) => {
    change((latest) => latest.map((line) => (sameCartLine(line, target) ? { ...line, qty: Math.max(1, qty) } : line)));
  }, []);

  const remove = useCallback((target: CartLine) => {
    change((latest) => latest.filter((line) => !sameCartLine(line, target)));
  }, []);

  const applyQuotes = useCallback((quotes: CartQuote[]) => {
    change((latest) => applyCartQuotes(latest, quotes));
  }, []);

  const removeOrdered = useCallback((code: string, items: OrderedGoods[]) => {
    if (settleOnce(code)) change((latest) => subtractOrdered(latest, items));
  }, []);

  const value = useMemo<CartContext>(
    () => ({
      lines,
      ready,
      count: lines.reduce((sum, l) => sum + l.qty, 0),
      subtotal: lines.reduce((sum, l) => sum + l.price * l.qty, 0),
      add,
      setQty,
      remove,
      applyQuotes,
      removeOrdered,
    }),
    [lines, ready, add, setQty, remove, applyQuotes, removeOrdered],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useCart(): CartContext {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useCart нь CartProvider дотор байх ёстой.");
  return ctx;
}
