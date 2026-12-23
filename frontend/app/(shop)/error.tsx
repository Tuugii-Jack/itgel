"use client";

import { useEffect } from "react";
import { ShopError } from "@/features/catalog/components/ShopStates";

export default function Error({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => console.error(error), [error]);
  return <ShopError onRetry={retry} />;
}
