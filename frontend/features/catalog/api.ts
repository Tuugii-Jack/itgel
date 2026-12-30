import { request } from "@/lib/api/client";
import type { Ad, Category, Product, Store } from "@/types";
import type { HomeCatalog } from "./sections";

export const shopCatalogApi = {
  home: () => request<HomeCatalog>("/home").then((r) => r.data),

  categories: () => request<Category[]>("/categories").then((r) => r.data),

  products: (query?: {
    category?: string;
    type?: "order" | "ready";
    q?: string;
    page?: number;
    pageSize?: number;
    sort?: "new" | "priceAsc" | "priceDesc" | "closing";
    /** Дөнгөж эхэлсэн цаг: сервер тоохгүй, гэхдээ хаяг нь өөр тул CDN-ий эхлэхээс өмнөх хариу буцахгүй. */
    since?: string;
  }) => request<Product[]>("/products", { query }),

  /** `since` — `products`-ынхтой ижил. */
  product: (id: string, since?: string) =>
    request<Product>(`/products/${id}`, { query: { since } }).then((r) => r.data),

  store: () => request<Store>("/store").then((r) => r.data),

  ads: () => request<Ad[]>("/ads").then((r) => r.data),
};
