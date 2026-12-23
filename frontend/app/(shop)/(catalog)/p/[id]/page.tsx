import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ProductDetail } from "@/features/catalog/components/product/ProductDetail";
import { productDescription, productJsonLd } from "@/features/catalog/productSeo";
import { loadProduct } from "@/features/catalog/server/load";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";
export const revalidate = 60;

type Props = { params: Promise<{ id: string }> };

/** Build үед нэг ч бараа бэлдэхгүй: анхны хүсэлтээр үүсэж, дараа нь кэшлэгдэнэ. */
export function generateStaticParams(): { id: string }[] {
  return [];
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const product = await loadProduct(id);
  if (product === "missing") return { title: "Бараа олдсонгүй — itgel" };
  if (!product) return pageMetadata({ path: `/p/${id}` });
  return pageMetadata({
    path: `/p/${id}`,
    title: `${product.name} — itgel`,
    description: productDescription(product),
    image: product.images[0],
  });
}

export default async function Page({ params }: Props) {
  const { id } = await params;
  const product = await loadProduct(id);
  if (product === "missing") notFound();

  return (
    <>
      {product && (
        <>
          <meta property='product:price:amount' content={String(product.price)} />
          <meta property='product:price:currency' content='MNT' />
          <script type='application/ld+json' dangerouslySetInnerHTML={{ __html: productJsonLd(product) }} />
        </>
      )}
      <ProductDetail key={id} id={id} initial={product} />
    </>
  );
}
