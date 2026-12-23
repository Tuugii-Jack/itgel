import type { MetadataRoute } from "next";
import { loadProductIdsOnSale } from "@/features/catalog/server/load";
import { SITE_URL } from "@/lib/seo";

/** Build үед API шаардахгүйн тулд хүсэлтээр гарна. Барааны жагсаалт нь цагт нэг л татагдана. */
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const ids = await loadProductIdsOnSale();
  return [SITE_URL, `${SITE_URL}/order`, ...ids.map((id) => `${SITE_URL}/p/${id}`)].map((url) => ({ url }));
}
