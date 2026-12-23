"use client";

import { useEffect, useState } from "react";
import { BackBar } from "@/components/layout/BackBar";
import { Button, Empty, ErrorNote, Stale, Tabs } from "@/components/ui";
import { api } from "@/lib/api";
import { LEAD_TIME } from "@/lib/shopFacts";
import type { Category } from "@/types";
import { useCategoryParam } from "../hooks/useCategoryParam";
import { useProductList } from "../hooks/useProductList";
import { ORDER_PAGE_SIZE, toSection, type OrderCatalog } from "../sections";
import { ProductGrid, ProductGridSkeleton } from "./ProductGrid";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 md:px-6";

/** Захиалгын барааны бүх жагсаалт. */
export function OrderProductsPage({ initial }: { initial: OrderCatalog | null }) {
  const [category, setCategory] = useCategoryParam();
  const [categories, setCategories] = useState<Category[]>(initial?.categories ?? []);
  const [first] = useState(() => initial && toSection(initial.products));
  const list = useProductList({ type: "order", category, pageSize: ORDER_PAGE_SIZE, initial: first });

  useEffect(() => {
    if (initial) return;
    api.categories().then(setCategories).catch(() => {});
  }, [initial]);

  const items = list.data?.items ?? [];
  return (
    <div className="pb-7 md:pt-11 md:pb-20">
      <BackBar title="Захиалгын бараа" />
      <div className={WRAP}>
        <h1 className="m-0 text-[44px] leading-[1.12] font-extrabold tracking-[-0.035em] text-secondary max-md:sr-only">Захиалгын бараа</h1>
        <p className="m-0 text-[16px] text-ink-2 md:mt-2 md:text-[19px]">{LEAD_TIME} ирнэ. Хугацаа дуусахад захиалга хаагдана.</p>
      </div>
      <Tabs
        chips
        label="Барааны ангилал"
        className={`${WRAP} py-3.5 md:pt-[26px] md:pb-[30px]`}
        items={[{ id: "", label: "Бүгд" }, ...categories.map((c) => ({ id: c.id, label: c.name }))]}
        value={category ?? ""}
        onChange={(id) => setCategory(id || null)}
      />
      <div className={WRAP}>
        {list.data ? (
          <Stale busy={list.refreshing}>
            {items.length > 0 ? <ProductGrid products={items} /> : (
              <Empty>
                {category ? "Энэ ангилалд одоогоор бараа алга." : "Одоогоор захиалгын бараа алга."}
                {category && <Button variant="outline" onClick={() => setCategory(null)}>Бүх барааг үзэх</Button>}
              </Empty>
            )}
          </Stale>
        ) : !list.error && <ProductGridSkeleton />}
        {list.error && <div className="pt-5"><ErrorNote onRetry={list.retry}>{list.error}</ErrorNote></div>}
        {list.data && !list.refreshing && list.data.page < list.data.pages && (
          <div className="pt-7 text-center md:pt-10">
            <Button variant="outline" size="bar" className="max-md:w-full" busyText="Ачаалж байна…" onClick={list.loadMore}>Цааш үзэх</Button>
          </div>
        )}
      </div>
    </div>
  );
}
