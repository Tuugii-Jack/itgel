"use client";

import { useParams } from "next/navigation";
import { TrackPage } from "@/features/orders/components/track/TrackPage";

export default function OrderPage() {
  return <TrackPage code={String(useParams<{ code: string }>().code ?? "").toUpperCase()} />;
}
