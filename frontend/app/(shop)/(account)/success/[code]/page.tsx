"use client";

import { use } from "react";
import { PayPage } from "@/features/payments/components/PayPage";

export default function SuccessPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  return <PayPage key={code} code={code} />;
}
