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
  mergeCartLine,
  parseCartJson,
  type CartLine,
  subtractOrdered,
  type CartQuote,
  type OrderedGoods,
} from "./cartParse";

export type { CartLine };

/**
 * Сагс зөвхөн браузерт хадгалагдана — backend дээр сагсны төлөв байхгүй.
 * Захиалга үүсгэх үед л сервер рүү явна.
 */
interface CartContext {
  lines: CartLine[];
  ready: boolean;
  count: number;
  subtotal: number;
  /** `false` — давхар даралт байсан тул нэмээгүй. */
  add: (line: CartLine) => boolean;
  setQty: (index: number, qty: number) => void;
  remove: (index: number) => void;
  applyQuotes: (quotes: CartQuote[]) => void;
  removeOrdered: (items: OrderedGoods[]) => void;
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

function persist(lines: CartLine[]) {
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(lines));
  } catch {
    /* quota / private mode */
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

function setCartLines(lines: CartLine[]) {
  persist(lines);
  emit({ lines, ready: true });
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

/** Удаан утсан дээр хариу хараагүй хүн товчийг дахин дардаг: тэр нь дахиад нэг ширхэг авах гэсэн үг биш. */
const DOUBLE_PRESS_MS = 700;
let lastAdd = { same: "", at: 0 };

export function CartProvider({ children }: { children: ReactNode }) {
  const { lines, ready } = useSyncExternalStore(
    subscribeCart,
    getCartSnapshot,
    getServerCartSnapshot,
  );

  useEffect(() => {
    hydrateCart();
  }, []);

  const add = useCallback((line: CartLine) => {
    const same = `${line.productId} ${JSON.stringify(line.selections)} ${line.qty}`;
    const now = Date.now();
    if (same === lastAdd.same && now - lastAdd.at < DOUBLE_PRESS_MS) return false;
    lastAdd = { same, at: now };
    setCartLines(mergeCartLine(snapshot.lines, line));
    return true;
  }, []);

  const setQty = useCallback((index: number, qty: number) => {
    setCartLines(
      snapshot.lines.map((line, i) => (i === index ? { ...line, qty: Math.max(1, qty) } : line)),
    );
  }, []);

  const remove = useCallback((index: number) => {
    setCartLines(snapshot.lines.filter((_, i) => i !== index));
  }, []);

  const applyQuotes = useCallback((quotes: CartQuote[]) => {
    setCartLines(applyCartQuotes(snapshot.lines, quotes));
  }, []);

  const removeOrdered = useCallback((items: OrderedGoods[]) => {
    hydrateCart();
    setCartLines(subtractOrdered(snapshot.lines, items));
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
