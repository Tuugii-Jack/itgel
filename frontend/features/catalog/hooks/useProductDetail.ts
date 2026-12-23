import { useEffect, useState } from "react";
import { useCountdown } from "@/components/ProductCard";
import { api, ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import {
  optionValueSoldOut,
  priceForSelections,
  productSoldOut,
  selectedSkuStock,
} from "@/lib/options";
import { useToast } from "@/lib/toast";
import type { Product } from "@/types";

function onlyChoices(product: Product | null): Record<string, string> {
  const choices: Record<string, string> = {};
  for (const opt of product?.options ?? []) {
    if (opt.values.length !== 1) continue;
    const value = opt.values[0]!;
    if (product!.type === "ready" && optionValueSoldOut(product!.skuStocks, {}, opt.name, value)) continue;
    choices[opt.name] = value;
  }
  return choices;
}

/** `initial` — серверээс ирсэн бараа. Байвал хөтөч дахин татахгүй. */
export function useProductDetail(id: string, initial: Product | null) {
  const cart = useCart();
  const toast = useToast();

  const [product, setProduct] = useState(initial);
  const [selections, setSelections] = useState(() => onlyChoices(initial));
  const [qty, setQty] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initial) return;
    api
      .product(id)
      .then((next) => {
        setProduct(next);
        setSelections(onlyChoices(next));
      })
      .catch((e: ApiError) => setError(e.message));
  }, [id, initial]);

  const closeLabel = useCountdown(product?.closeAt ?? null);

  const isOrder = product?.type === "order";
  const soldOut = product ? productSoldOut(product) : false;
  const closed = product
    ? product.status === "CLOSED" || closeLabel === "Хаагдсан"
    : false;
  const blocked = soldOut || closed;
  const options = product?.options ?? [];
  const missingOpt = options.find((o) => !selections[o.name]);
  const unitPrice = product
    ? priceForSelections(product.price, product.optionPrices, selections)
    : 0;
  const selectedStock = product
    ? selectedSkuStock(product.skuStocks, selections, options)
    : null;
  const lineStock = selectedStock != null ? selectedStock : product?.stock ?? 0;
  const selectedGone = !isOrder && selectedStock === 0;
  const cannotBuy =
    closed || soldOut || selectedGone || (!isOrder && lineStock <= 0);
  const qtyMax = isOrder ? 50 : Math.max(0, lineStock);
  const total = unitPrice * qty;

  const addToCart = () => {
    if (!product) return;
    if (closed) {
      const message = "Энэ барааны захиалга хаагдсан.";
      setNotice(message);
      toast.error(message);
      return;
    }
    if (missingOpt) {
      const message = `${missingOpt.name}-г сонгоно уу.`;
      setNotice(message);
      toast.error(message);
      return;
    }
    if (!isOrder && lineStock < qty) {
      const message = "Энэ сонголтын үлдэгдэл хүрэлцэхгүй байна.";
      setNotice(message);
      toast.error(message);
      return;
    }
    cart.add({
      productId: product.id,
      name: product.name,
      price: unitPrice,
      image: product.images[0] ?? null,
      type: product.type,
      selections: { ...selections },
      size: selections["Хэмжээ"] ?? null,
      color: selections["Өнгө"] ?? null,
      qty,
      arriveFrom: product.arriveFrom,
      arriveTo: product.arriveTo,
      stock: lineStock,
      ownerKind: product.ownerKind === "LEASING" ? "LEASING" : "SHOP",
    });
    toast.success("Сагсанд нэмэгдлээ. Өөр бараа нэмж болно.");
  };

  return {
    product,
    selections,
    setSelections,
    qty,
    setQty,
    error,
    notice,
    setNotice,
    closeLabel,
    addToCart,
    isOrder,
    soldOut,
    closed,
    blocked,
    options,
    missingOpt,
    unitPrice,
    selectedStock,
    lineStock,
    selectedGone,
    cannotBuy,
    qtyMax,
    total,
  };
}
