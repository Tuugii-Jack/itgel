"use client";

import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { CouriersPage } from "./CouriersPage";
import { HistoryPage } from "./HistoryPage";
import { StagesPage } from "./StagesPage";

/** `tab=couriers` — хүргэгчид, хариуцах дүүрэг. `tab=history` — өдрөөр нь түүх. Үлдсэн нь гурван шат. */
export function DeliveriesPage() {
  const [tab] = useWorkspaceQuery("tab");
  return tab === "couriers" ? <CouriersPage /> : tab === "history" ? <HistoryPage /> : <StagesPage />;
}
