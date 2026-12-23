import { HomePage } from "@/features/catalog/components/home/HomePage";
import { loadHome } from "@/features/catalog/server/load";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";
export const revalidate = 60;
export const metadata = pageMetadata({ path: "/" });

export default async function Page() {
  return <HomePage initial={await loadHome()} />;
}
