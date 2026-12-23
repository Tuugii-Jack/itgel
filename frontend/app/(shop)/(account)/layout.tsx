import type { ReactNode } from "react";
import { ShopFrame } from "@/components/layout/ShopFrame";

/** Сагс, төлбөр, захиалга, профайл: цэвэр статик. API удаан, унасан ч шууд нээгдэнэ. */
export default function AccountLayout({ children }: { children: ReactNode }) {
  return <ShopFrame>{children}</ShopFrame>;
}
