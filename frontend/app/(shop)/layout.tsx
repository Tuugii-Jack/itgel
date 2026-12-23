import type { ReactNode } from "react";
import { ShopFooter } from "@/components/layout/ShopFooter";
import { ShopHeader } from "@/components/layout/ShopHeader";
import { ShopNav } from "@/components/layout/ShopNav";
import { loadStore } from "@/features/catalog/server/load";
import { CartProvider } from "@/lib/cart";
import { SessionProvider } from "@/lib/session";

export default async function ShopLayout({ children }: { children: ReactNode }) {
  const store = await loadStore();
  return (
    <SessionProvider>
      <CartProvider>
        <div className="shop-shell flex min-h-dvh flex-col bg-bg">
          <ShopHeader store={store} />
          <main className="flex-1">{children}</main>
          <ShopFooter store={store} />
        </div>
        <ShopNav />
      </CartProvider>
    </SessionProvider>
  );
}
