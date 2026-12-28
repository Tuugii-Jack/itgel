"use client";

import { useState } from "react";
import { Skeleton } from "@/components/ui";
import { SignInPage } from "@/features/auth/components/SignIn";
import { isNamed, useSession } from "@/lib/session";
import { GoodsSkeleton, MyGoods } from "./MyGoods";

/** Доод цэсний «Миний захиалга». Нэвтрээгүй хүн шууд утсаараа нэвтэрнэ: код бичих хэсэг байхгүй. */
export function MyGoodsPage() {
  const { me, loading } = useSession();
  const [choosing, setChoosing] = useState(false);
  if (isNamed(me)) return <MyGoods key={me.id} choosing={choosing} onChoosing={setChoosing} />;
  if (loading) return <div className="mx-auto w-full max-w-[860px] px-4 pt-[18px] pb-10 lg:px-6 lg:pt-11 lg:pb-20"><Skeleton className="mb-7 h-9 w-56 lg:h-12" /><GoodsSkeleton /></div>;
  return (
    <SignInPage back="/">
      <p className="m-0 text-[17px] leading-[1.5] text-ink-2">Захиалсан дугаараараа нэвтрэхэд бүх бараа тань энд гарна.</p>
    </SignInPage>
  );
}
