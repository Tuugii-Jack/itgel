"use client";

import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { isProductId } from "@/lib/productId";
import type { Product } from "@/types";
import { ShopNotFound } from "../ShopStates";
import { ProductDetail } from "./ProductDetail";

/**
 * Барааны «олдсонгүй» хуудас хэдэн минут кэшлэгддэг. Энэ хооронд захиалга нь эхэлж гарч ирсэн байж болно: нэг удаа шууд
 * асуугаад, байвал барааг нь харуулна.
 */
export function MissingProduct() {
  const { id } = useParams<{ id: string }>();
  const [product, setProduct] = useState<Product | null>(null);
  useEffect(() => {
    if (!isProductId(id)) return;
    let live = true;
    api.product(id).then((found) => { if (live) setProduct(found); }, () => undefined);
    return () => { live = false; };
  }, [id]);
  return product ? <ProductDetail id={id} initial={product} /> : <ShopNotFound />;
}
