import { useCallback, useEffect, useRef } from "react";
import { api } from "@/lib/api";
import { useCart } from "@/lib/cart";

/**
 * Сагс нээгдэхэд үнэ, үлдэгдлийг нэг удаа шинэчилнэ. Буцаасан функц дахин шинэчилнэ: захиалга татгалзсан үед.
 * Амжилтгүй бол сагс хэвээр ажиллана.
 */
export function useCartRefresh(): () => void {
  const { ready, lines, applyQuotes } = useCart();
  const asked = useRef(false);

  const refresh = useCallback(() => {
    api
      .quoteCart(lines.map(({ productId, selections }) => ({ productId, selections })))
      .then(applyQuotes)
      .catch(() => {});
  }, [lines, applyQuotes]);

  useEffect(() => {
    if (!ready || lines.length === 0 || asked.current) return;
    asked.current = true;
    refresh();
  }, [ready, lines, refresh]);

  return refresh;
}
