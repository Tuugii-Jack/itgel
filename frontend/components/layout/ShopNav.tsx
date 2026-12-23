"use client";

import { usePathname } from "next/navigation";
import { BottomNav } from "@/components/ui";
import { BagIcon, HomeIcon, TruckIcon, UserIcon } from "@/components/ui/icons";
import { useCart } from "@/lib/cart";
import { trimTrailingSlash } from "@/lib/pathname";

/** Утасны доод цэс. Өөрийн доод товчтой (`page-bar`) хуудсанд CSS нь нууна. */
export function ShopNav() {
  const { count } = useCart();
  const path = trimTrailingSlash(usePathname());
  if (path === "/checkout" || path.startsWith("/success")) return null;
  return (
    <BottomNav
      items={[
        { href: "/", label: "Нүүр", icon: <HomeIcon />, current: path === "/" || path === "/order" },
        { href: "/t", label: "Захиалга", icon: <TruckIcon />, current: path === "/t" || path.startsWith("/t/") },
        { href: "/cart", label: "Сагс", icon: <BagIcon />, current: path === "/cart", count, prefetch: count > 0 },
        { href: "/profile", label: "Профайл", icon: <UserIcon />, current: path === "/profile" },
      ]}
    />
  );
}
