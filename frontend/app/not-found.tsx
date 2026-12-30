import type { Metadata } from "next";
import Link from "next/link";
import { ShopNotFound } from "@/features/catalog/components/ShopStates";

export const metadata: Metadata = { title: "Хуудас олдсонгүй — itgel" };

/**
 * Ямар ч замд таарахгүй хаяг. Next энэ хэсгийг хуудас БҮРИЙН хариунд хавсаргадаг тул энд өгөгдөл
 * татахгүй, дэлгүүрийн layout хэрэглэхгүй: админы хуудас бүр түүнээс болж удааширна.
 */
export default function NotFound() {
  return (
    <div className="min-h-dvh bg-bg">
      <Link href="/" prefetch={false} className="mx-auto flex max-w-[1200px] items-center gap-2.5 px-4 py-3 text-[23px] font-extrabold tracking-[-0.02em] text-secondary no-underline md:px-6">
        {/* eslint-disable-next-line @next/next/no-img-element -- статик 404: зургийн боловсруулалт хэрэггүй */}
        <img src="/logo.webp" alt="" width={50} height={34} loading="lazy" />
        Итгэл
      </Link>
      <ShopNotFound />
    </div>
  );
}
