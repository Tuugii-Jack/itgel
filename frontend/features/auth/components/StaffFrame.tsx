import Image from "next/image";
import type { ReactNode } from "react";

/** Ажилтны нэвтрэх, хэсэг сонгох хуудасны хүрээ. */
export const StaffFrame = ({ children }: { children: ReactNode }) => (
  <main className="flex min-h-dvh flex-col items-center bg-surface px-4 pt-11 pb-10 sm:justify-center sm:pt-10">
    <div className="mb-6 flex items-center gap-3.5 text-[28px] font-extrabold tracking-[-0.02em] text-secondary">
      <Image src="/logo.webp" alt="" width={62} height={42} priority unoptimized className="h-[42px] w-auto" />
      Итгэл
    </div>
    <div className="w-full max-w-[430px] rounded-[20px] border border-line bg-bg p-[22px] sm:p-8">{children}</div>
  </main>
);
