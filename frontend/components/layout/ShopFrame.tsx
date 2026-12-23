"use client";

import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import type { StoreContact } from "@/features/catalog/sections";
import { api } from "@/lib/api";
import { knownStoreContact, rememberStoreContact, storeContactIsOld, subscribeStoreContact } from "@/lib/storeContact";
import { ShopFooter } from "./ShopFooter";
import { ShopHeader } from "./ShopHeader";
import { ShopNav } from "./ShopNav";

/**
 * Дэлгүүрийн толгой, хөл, доод цэс. `store` — каталогийн хуудас серверээс авчирсан утас, хаяг.
 * Байхгүй бол (статик хуудас, эсвэл API унасан) хөтөч сүүлд мэдсэнээ харуулж, хуучирсан бол шинэчилнэ.
 */
export function ShopFrame({ store = null, children }: { store?: StoreContact | null; children: ReactNode }) {
  const known = useSyncExternalStore(subscribeStoreContact, knownStoreContact, () => null);
  useEffect(() => {
    if (store) rememberStoreContact(store);
    // Амжилтгүй бол хуучнаараа үлдэж, дараагийн хуудсанд дахин оролдоно.
    else if (storeContactIsOld()) api.store().then(rememberStoreContact, () => undefined);
  }, [store]);
  const contact = store ?? known;
  return (
    <>
      <div className="shop-shell flex min-h-dvh flex-col bg-bg">
        <ShopHeader store={contact} />
        <main className="flex-1">{children}</main>
        <ShopFooter store={contact} />
      </div>
      <ShopNav />
    </>
  );
}
