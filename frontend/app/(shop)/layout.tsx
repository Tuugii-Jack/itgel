import type { ReactNode } from "react";
import { EarlyTaps } from "@/components/layout/EarlyTaps";
import { CATCH_EARLY_TAPS } from "@/components/layout/earlyTapScript";
import { CartProvider } from "@/lib/cart";
import { SessionProvider } from "@/lib/session";

/** Энд серверээс өгөгдөл татахгүй: татвал сагс, профайл хүртэл хугацаатай болж, API-г хүлээдэг болно. */
export default function ShopLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <script dangerouslySetInnerHTML={{ __html: CATCH_EARLY_TAPS }} />
      <CartProvider>
        {children}
        <EarlyTaps />
      </CartProvider>
    </SessionProvider>
  );
}
