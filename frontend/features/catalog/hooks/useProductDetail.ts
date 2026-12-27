import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { useCart } from "@/lib/cart";
import {
  comboOf,
  optionValueMissing,
  optionValueSoldOut,
  priceForSelections,
  productSoldOut,
  selectedSkuStock,
  selectionImage,
} from "@/lib/options";
import { isClosed } from "@/lib/closing";
import { useToast } from "@/lib/toast";
import { useClosing } from "@/lib/useClosing";
import type { Product } from "@/types";

function onlyChoices(product: Product | null): Record<string, string> {
  const choices: Record<string, string> = {};
  for (const opt of product?.options ?? []) {
    if (opt.values.length !== 1) continue;
    const value = opt.values[0]!;
    if (optionValueMissing(product!, {}, opt.name, value)) continue;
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
  /** `option` өгвөл тэр сонголтынхоо дэргэд гарна. */
  const [notice, setNotice] = useState<{ message: string; option?: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (initial) return;
    api
      .product(id)
      .then((next) => {
        setProduct(next);
        setSelections(onlyChoices(next));
      })
      .catch((e: ApiError) => setError(e.code === "NOT_FOUND" ? "missing" : e.message));
  }, [id, initial, attempt]);

  const timeUp = useClosing(product?.closeAt, isClosed, false);

  const isOrder = product?.type === "order";
  const soldOut = product ? productSoldOut(product) : false;
  const closed = product
    ? product.status === "CLOSED" || timeUp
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
    const refuse = (message: string, option?: string) => {
      setNotice({ message, option });
      toast.error(message);
    };
    if (closed) return refuse("Энэ барааны захиалга хаагдсан.");
    if (missingOpt) return refuse(`${missingOpt.name} сонгоно уу.`, missingOpt.name);
    if (comboOf(product, selections)?.unavailable) return refuse("Энэ хослол байхгүй. Өөр сонголт авна уу.");
    if (!isOrder && lineStock < qty) return refuse("Энэ сонголтын үлдэгдэл хүрэлцэхгүй байна.");
    setNotice(null);
    const added = cart.add({
      productId: product.id,
      name: product.name,
      price: unitPrice,
      image: selectionImage(product, selections),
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
    if (added) toast.success("Сагсанд нэмлээ", { label: "Сагс", href: "/cart" });
  };

  return {
    product,
    selections,
    setSelections,
    resetSelections: () => setSelections(onlyChoices(product)),
    qty,
    setQty,
    error,
    retry: () => {
      setError(null);
      setAttempt((n) => n + 1);
    },
    notice,
    setNotice,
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
