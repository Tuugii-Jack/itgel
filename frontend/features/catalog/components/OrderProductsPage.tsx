"use client";

import { deferEffect } from "@/lib/deferEffect";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ProductCard } from "@/components/ProductCard";
import { Button, Empty, ErrorNote, Skeleton } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import type { Category } from "@/types";
import { EMPTY_SECTION, ORDER_PAGE_SIZE, toSection, type OrderCatalog, type SectionData } from "../sections";

const GUTTER = "mx-auto w-full max-w-[1440px] px-4 sm:px-6 lg:px-8 xl:px-10";

/** Захиалгын барааны бүх жагсаалт — нүүрээс «Бүгдийг үзэх». */
export function OrderProductsPage({ initial }: { initial: OrderCatalog | null }) {
  const searchParams = useSearchParams();
  // Кэшлэгдсэн HTML ангилалгүй гардаг тул ?category=-г hydrate хийсний дараа л хэрэглэнэ.
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);
  const category = hydrated ? searchParams.get("category") : null;
  return <OrderProducts key={category} initial={initial} initialCategory={category} />;
}

const noSubscription = () => () => {};

function OrderProducts({
  initial,
  initialCategory,
}: {
  initial: OrderCatalog | null;
  initialCategory: string | null;
}) {
  const ready = initial && initialCategory === null ? toSection(initial.products) : null;
  const skipFirstLoad = useRef(ready !== null);
  const [categories, setCategories] = useState<Category[]>(initial?.categories ?? []);
  const [category, setCategory] = useState<string | null>(initialCategory);
  const [{ items, total, page, pages }, setList] = useState<SectionData>(ready ?? EMPTY_SECTION);
  const [loading, setLoading] = useState(ready === null);
  const [moreLoading, setMoreLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initial) return;
    api
      .categories()
      .then(setCategories)
      .catch(() => {});
  }, [initial]);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await api.products({
        type: "order",
        category: category ?? undefined,
        page: 1,
        pageSize: ORDER_PAGE_SIZE,
        sort: "closing",
      });
      setList(toSection(result));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Бараа ачаалж чадсангүй.");
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    if (skipFirstLoad.current) {
      skipFirstLoad.current = false;
      return;
    }
    return deferEffect(() => { void load(); });
  }, [load]);

  const loadMore = async () => {
    setMoreLoading(true);
    try {
      const result = await api.products({
        type: "order",
        category: category ?? undefined,
        page: page + 1,
        pageSize: ORDER_PAGE_SIZE,
        sort: "closing",
      });
      const next = toSection(result, page + 1);
      setList((prev) => ({ ...next, items: [...prev.items, ...next.items] }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Бараа ачаалж чадсангүй.");
    } finally {
      setMoreLoading(false);
    }
  };

  return (
    <div className='page pb-24'>
      <div className={`${GUTTER} pt-6 lg:pt-8`}>
        <h1 className='m-0 text-[22px] font-medium lg:text-[28px]'>
          Захиалгын бараа
        </h1>
        <p className='mt-1 mb-0 text-[13px] text-ink-2 lg:text-[15px]'>
          Одоо захиалж, ирэхэд мэдэгдэнэ
        </p>
      </div>

      <div
        className={`no-scrollbar flex gap-2 overflow-x-auto ${GUTTER} pt-4 lg:pt-5`}
      >
        <Chip active={category === null} onClick={() => setCategory(null)}>
          Бүгд
        </Chip>
        {categories.map((c) => (
          <Chip
            key={c.id}
            active={category === c.id}
            onClick={() => setCategory(c.id)}
          >
            {c.name}
          </Chip>
        ))}
      </div>

      {error && (
        <div className={`${GUTTER} pt-4`}>
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      {loading && (
        <div
          className={`grid grid-cols-2 gap-4 pt-6 sm:grid-cols-3 lg:grid-cols-4 ${GUTTER}`}
        >
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className='flex flex-col gap-2.5'>
              <Skeleton className='aspect-square w-full rounded-[12px]' />
              <Skeleton className='h-4 w-4/5' />
              <Skeleton className='h-5 w-2/5' />
            </div>
          ))}
        </div>
      )}

      {!loading && items.length === 0 && (
        <Empty>Энэ ангилалд одоогоор бараа алга.</Empty>
      )}

      {!loading && items.length > 0 && (
        <>
          <div className={`${GUTTER} flex justify-end pt-4`}>
            <span className='rounded-full bg-primary-soft px-3 py-1 text-[13px] font-medium text-primary'>
              {total} бараа
            </span>
          </div>
          <div
            className={`grid grid-cols-2 gap-4 pt-4 sm:grid-cols-3 lg:grid-cols-4 ${GUTTER}`}
          >
            {items.map((product) => (
              <ProductCard key={product.id} product={product} />
            ))}
          </div>
          {page < pages && (
            <div className={`flex justify-center pt-6 ${GUTTER}`}>
              <Button
                variant='outline'
                onClick={loadMore}
                loading={moreLoading}
              >
                Цааш үзэх · {total - items.length} бараа
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Chip({
  children,
  active,
  onClick,
}: {
  children: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type='button'
      onClick={onClick}
      className={`h-10 shrink-0 cursor-pointer whitespace-nowrap rounded-[8px] border px-4 text-[14px] leading-tight transition-all
        ${
          active
            ? "border-primary bg-primary text-white shadow-sm shadow-primary/20"
            : "border-line bg-bg text-ink hover:border-primary-muted hover:bg-primary-soft hover:text-primary"
        }`}
    >
      {children}
    </button>
  );
}
