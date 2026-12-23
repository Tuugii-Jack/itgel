import { useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useCart } from "@/lib/cart";

/** Сагс, checkout нээгдэхэд үнэ, үлдэгдлийг нэг удаа шинэчилнэ. Амжилтгүй бол сагс хэвээр ажиллана. */
export function useCartRefresh(): void {
  const { ready, lines, applyQuotes } = useCart();
  const asked = useRef(false);

  useEffect(() => {
    if (!ready || lines.length === 0 || asked.current) return;
    asked.current = true;
    api
      .quoteCart(lines.map(({ productId, selections }) => ({ productId, selections })))
      .then(applyQuotes)
      .catch(() => {});
  }, [ready, lines, applyQuotes]);
}
