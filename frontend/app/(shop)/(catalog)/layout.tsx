import type { ReactNode } from "react";
import { ShopFrame } from "@/components/layout/ShopFrame";
import { loadStore } from "@/features/catalog/server/load";

/** Нүүр, /order, /p/[id]: хуудас нь өөрөө 60 секунд тутам шинэчлэгддэг тул утас, хаяг HTML-дээ ирнэ. */
export default async function CatalogLayout({ children }: { children: ReactNode }) {
  return <ShopFrame store={await loadStore()}>{children}</ShopFrame>;
}
