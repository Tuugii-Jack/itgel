import Link from "next/link";
import { ProductImage } from "@/components/ProductImage";
import { buttonClass, LinkPending } from "@/components/ui";
import { LEAD_TIME } from "@/lib/shopFacts";
import type { Product } from "@/types";

export const HERO_TITLE = "Үйлдвэрийн үнээр захиалаарай";

/** Админ зар тавиагүй үед. Зураг нь хамгийн түрүүнд хаагдах барааных: зохиомол зураг тавихгүй. */
export function Hero({ product, has }: { product: Product | undefined; has: { order: boolean; ready: boolean } }) {
  const image = product?.images[0];
  return (
    <section className="overflow-hidden bg-primary-soft text-secondary md:flex md:min-h-[440px] lg:min-h-[500px]">
      <div className="px-5 pt-8 pb-6 md:flex md:flex-1 md:flex-col md:justify-center md:py-12 md:pr-4 md:pl-[max(1.5rem,calc((100vw-1152px)/2))]">
        <h1 className="m-0 text-[38px] leading-[1.08] font-extrabold tracking-[-0.03em] text-balance lg:text-[54px] lg:leading-[1.06] lg:tracking-[-0.04em]">
          {HERO_TITLE}
        </h1>
        <p className="mt-3.5 mb-0 max-w-[300px] text-[17px] leading-[1.45] text-ink-2 md:max-w-[430px] lg:mt-[22px] lg:text-[20px] lg:leading-[1.5]">
          Одоо захиалбал {LEAD_TIME} ирнэ. Ирэхэд нь бид танд мэдэгдэнэ.
        </p>
        <div className="mt-8 hidden flex-wrap gap-3 md:flex">
          {has.order && (
            <Link href="/order" className={buttonClass({ size: "bar" })}>
              Захиалгын бараа үзэх
              <LinkPending />
            </Link>
          )}
          {has.ready && <a href="#ready" className={`${buttonClass({ size: "bar", variant: "outline" })} text-secondary`}>Бэлэн бараа</a>}
        </div>
      </div>
      {image && (
        <Link href={`/p/${product.id}`} prefetch={false} aria-label={product.name} className="relative block h-[270px] md:h-auto md:flex-[1.25]">
          <span aria-hidden className="absolute inset-y-0 left-0 w-[21%] bg-primary [clip-path:polygon(0_0,100%_0,26%_100%,0_100%)] md:w-[34%] md:[clip-path:polygon(48%_0,86%_0,38%_100%,0_100%)]" />
          <ProductImage
            src={image}
            alt=""
            eager
            sizes="(min-width: 768px) 640px, 86vw"
            className="absolute inset-y-0 right-0 h-full w-[86%] object-cover [clip-path:polygon(19%_0,100%_0,100%_100%,0_100%)] md:w-[82%] md:[clip-path:polygon(20%_0,100%_0,100%_100%,0_100%)]"
          />
          <LinkPending />
        </Link>
      )}
    </section>
  );
}
