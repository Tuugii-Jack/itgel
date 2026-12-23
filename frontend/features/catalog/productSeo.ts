import { priceLabel, productSoldOut } from "@/lib/options";
import { SITE_URL } from "@/lib/seo";
import type { Product } from "@/types";

const DESCRIPTION_LIMIT = 200;

/** Үнэ эхэндээ байна: Facebook-ийн холбоос дээр тайлбарын эхний мөр л харагддаг. */
export function productDescription(product: Product): string {
  const kind = product.type === "order" ? "Захиалгын бараа" : "Бэлэн бараа";
  const about = product.description?.replace(/\s+/g, " ").trim();
  const text = `${priceLabel(product.price, product.priceMax)} · ${kind}${about ? `. ${about}` : ""}`;
  return text.length > DESCRIPTION_LIMIT ? `${text.slice(0, DESCRIPTION_LIMIT - 1).trimEnd()}…` : text;
}

function availability(product: Product): string {
  if (product.status !== "ACTIVE" || productSoldOut(product)) return "OutOfStock";
  return product.type === "order" ? "PreOrder" : "InStock";
}

/** schema.org Product. Цаг оруулахгүй: хуудас бүр шинэчлэгдэх тоолонд өөрчлөгдвөл Vercel-ийн бичилт өснө. */
export function productJsonLd(product: Product): string {
  const url = `${SITE_URL}/p/${product.id}`;
  const range = product.priceMax != null && product.priceMax > product.price;
  const data = {
    "@context": "https://schema.org",
    "@type": "Product",
    name: product.name,
    description: product.description ?? undefined,
    image: product.images.length > 0 ? product.images : undefined,
    category: product.category?.name,
    url,
    offers: {
      ...(range
        ? { "@type": "AggregateOffer", lowPrice: product.price, highPrice: product.priceMax }
        : { "@type": "Offer", price: product.price }),
      priceCurrency: "MNT",
      availability: `https://schema.org/${availability(product)}`,
      inventoryLevel: product.type === "ready" ? { "@type": "QuantitativeValue", value: product.stock } : undefined,
      url,
    },
  };
  // Барааны нэр, тайлбарт </script> байвал хуудас руу код орж болно.
  return JSON.stringify(data).replace(/</g, "\\u003c");
}
