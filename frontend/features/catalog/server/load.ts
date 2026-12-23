import { unstable_cache } from "next/cache";
import { cache } from "react";
import { isProductId } from "@/lib/productId";
import type { Envelope } from "@/lib/api/client";
import type { Category, Product } from "@/types";
import type { HomeCatalog, OrderCatalog, StoreContact } from "../sections";

/**
 * Нүүр, /order, /p/[id]-ийн нийтийн өгөгдлийг сервер дээр уншина.
 *
 * API хариу өгөхгүй бол null буцаана: хуудас хоосон гарч, хөтөч өгөгдлөө өөрөө татна.
 * Хуудсууд `force-static` тул cookie, header унших боломжгүй — хувийн мэдээлэл кэшэд орохгүй.
 */
const TIMEOUT_MS = 3_000;
const SITEMAP_REFRESH_SEC = 3_600;
/** Утас, хаяг ховор өөрчлөгдөнө. Хуудас нь 5 минут хуучирч болох тул нийт 10 минут: `lib/storeContact.ts`. */
const STORE_REFRESH_SEC = 300;

// NEXT_PUBLIC_ утга build үед кодод бичигддэг. CATALOG_API_URL-ийг зөвхөн тест ажиллах үед өгнө.
const API_URL =
  process.env.CATALOG_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

async function get(path: string, init: RequestInit): Promise<Response> {
  return fetch(`${API_URL}${path}`, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
}

async function read<T>(path: string): Promise<Envelope<T>> {
  const res = await get(path, { cache: "no-store" });
  if (!res.ok) throw new Error(`${path}: ${res.status}`);
  return (await res.json()) as Envelope<T>;
}

/** Хоосон хуудсыг ердөө 1 секунд хадгална: `unstable_cache` хуудасны хугацааг богиносгодог. */
const keepBriefly = unstable_cache(async () => true, ["catalog-unavailable"], { revalidate: 1 });

async function unavailable(error: unknown): Promise<null> {
  console.error("Каталог сервер дээр уншигдсангүй:", error instanceof Error ? error.message : error);
  await keepBriefly();
  return null;
}

/** Толгой, хөлд. Хөтчөөс нэмэлт хүсэлт гаргахгүйн тулд сервер дээр уншина. Алдаа гарвал хөлгүй гарна. */
export async function loadStore(): Promise<StoreContact | null> {
  try {
    const res = await get("/store", { next: { revalidate: STORE_REFRESH_SEC } });
    if (!res.ok) throw new Error(`/store: ${res.status}`);
    return contactOf(((await res.json()) as Envelope<StoreContact>).data);
  } catch (error) {
    console.error("Дэлгүүрийн мэдээлэл уншигдсангүй:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** Данс, тохиргооны бусад талбар кэшлэгдсэн HTML-д орохгүй. */
const contactOf = ({ storeName, address, workHours, phone, facebookUrl }: StoreContact): StoreContact => (
  { storeName, address, workHours, phone, facebookUrl });

export async function loadHome(): Promise<HomeCatalog | null> {
  try {
    const { store, categories, ads, order, ready } = (await read<HomeCatalog>("/home")).data;
    return { store: contactOf(store), categories, ads, order, ready };
  } catch (error) {
    return unavailable(error);
  }
}

export async function loadOrderCatalog(pageSize: number): Promise<OrderCatalog | null> {
  try {
    const [categories, products] = await Promise.all([
      read<Category[]>("/categories"),
      read<Product[]>(`/products?type=order&page=1&pageSize=${pageSize}&sort=closing`),
    ]);
    return { categories: categories.data, products };
  } catch (error) {
    return unavailable(error);
  }
}

/** "missing" — API ийм бараа алга гэж хэлсэн. null — API хариу өгсөнгүй. */
export const loadProduct = cache(async (id: string): Promise<Product | "missing" | null> => {
  if (!isProductId(id)) return "missing";
  try {
    const res = await get(`/products/${id}`, { cache: "no-store" });
    const body = (await res.json()) as { data?: Product; error?: { code?: string } };
    // Зөвхөн манай API-ийн 404. Vercel өөрөө (deployment алга гэх мэт) 404 өгвөл бараа биш, API алга.
    if (res.status === 404 && body.error?.code === "NOT_FOUND") return "missing";
    if (!res.ok || !body.data) throw new Error(`/products/${id}: ${res.status}`);
    return body.data;
  } catch (error) {
    return unavailable(error);
  }
});

/** Худалдаанд байгаа бүх бараа. Алдаа гарвал шиднэ — хоосон sitemap гаргахгүй. */
export async function loadProductIdsOnSale(): Promise<string[]> {
  const page = async (n: number) => {
    const res = await get(`/products?page=${n}&pageSize=60`, { next: { revalidate: SITEMAP_REFRESH_SEC } });
    if (!res.ok) throw new Error(`/products: ${res.status}`);
    return (await res.json()) as Envelope<Product[]>;
  };
  const first = await page(1);
  const rest = await Promise.all(Array.from({ length: Math.max(0, (first.meta?.pages ?? 1) - 1) }, (_, i) => page(i + 2)));
  const ids = [first, ...rest].flatMap(({ data }) => data.filter((p) => p.status === "ACTIVE").map((p) => p.id));
  return [...new Set(ids)];
}
