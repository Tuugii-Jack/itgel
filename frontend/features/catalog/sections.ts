import type { Envelope } from "@/lib/api/client";
import type { Ad, Category, Product, Store } from "@/types";

export const ORDER_PAGE_SIZE = 20;

export type StoreContact = Pick<Store, "storeName" | "address" | "workHours" | "phone" | "facebookUrl">;

export interface HomeCatalog {
  store: StoreContact;
  categories: Category[];
  ads: Ad[];
  order: Envelope<Product[]>;
  ready: Envelope<Product[]>;
}

export interface OrderCatalog {
  categories: Category[];
  products: Envelope<Product[]>;
}

export interface SectionData {
  items: Product[];
  total: number;
  page: number;
  pages: number;
}

export const EMPTY_SECTION: SectionData = { items: [], total: 0, page: 1, pages: 1 };

export function toSection({ data, meta }: Envelope<Product[]>, page = 1): SectionData {
  return { items: data, total: meta?.total ?? data.length, page: meta?.page ?? page, pages: meta?.pages ?? 1 };
}
