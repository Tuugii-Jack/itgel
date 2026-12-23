import { ProductCard } from "@/components/ProductCard";
import { Skeleton } from "@/components/ui";
import type { Product } from "@/types";

const GRID = "grid grid-cols-2 gap-x-3 gap-y-6 lg:grid-cols-3 lg:gap-x-6 lg:gap-y-10";

export function ProductGrid({ products }: { products: readonly Product[] }) {
  return <div className={GRID}>{products.map((product) => <ProductCard key={product.id} product={product} />)}</div>;
}

/** Карттай яг ижил өндөр: бараа ирэхэд хуудас үсрэхгүй. */
export function ProductGridSkeleton({ count = 6 }: { count?: number }) {
  return (
    <div className={GRID} aria-label="Ачаалж байна" aria-busy>
      {Array.from({ length: count }, (_, i) => (
        <div key={i}>
          <Skeleton className="aspect-square w-full rounded-[14px] lg:rounded-[18px]" />
          <Skeleton className="mt-2.5 h-5 w-4/5 lg:mt-3.5 lg:h-6" />
          <Skeleton className="mt-1 h-7 w-1/2 lg:h-9" />
          <Skeleton className="mt-0.5 h-[18px] w-1/4 lg:hidden" />
        </div>
      ))}
    </div>
  );
}
