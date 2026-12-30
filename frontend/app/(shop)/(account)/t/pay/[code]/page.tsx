"use client";

import { use } from "react";
import { PayPage } from "@/features/payments/components/PayPage";

/** Ирсэн барааны карго, хураамж төлөх. Сагсны төлбөр `/success`-д: энд цэсний «Миний захиалга» идэвхтэй. */
export default function CollectPayPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  return <PayPage key={code} code={code} />;
}
