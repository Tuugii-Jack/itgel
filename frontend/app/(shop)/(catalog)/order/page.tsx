import { OrderProductsPage } from "@/features/catalog/components/OrderProductsPage";
import { ORDER_PAGE_SIZE } from "@/features/catalog/sections";
import { loadOrderCatalog } from "@/features/catalog/server/load";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";
export const revalidate = 60;
export const metadata = pageMetadata({ path: "/order", title: "Захиалгын бараа — itgel" });

export default async function Page() {
  return <OrderProductsPage initial={await loadOrderCatalog(ORDER_PAGE_SIZE)} />;
}
