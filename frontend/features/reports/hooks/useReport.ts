import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { AdminProduct, ProductReportRow, RevenueReport } from "@/types";

export type Period = "3m" | "6m" | "1y";
export type ReportRow = ProductReportRow & { image: string | null };
/** Сервер үүнээс олон барааг чимээгүй хаядаг: нийлбэр нь дутуу гарна. */
export const MAX_PRODUCTS = 200;
const PICK_WAIT_MS = 350;
const message = (e: unknown) => (e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");

const unsold = (product: AdminProduct): ProductReportRow => ({
  productId: product.id, name: product.name, category: product.category?.name ?? null,
  soldQty: 0, soldAmount: 0, returnedQty: 0, returnedAmount: 0, netQty: 0, netAmount: 0, sellPrice: product.currentRound?.sellPrice ?? 0,
});

/** Зарагдсан бараа ба зарагдаагүй бараа нэг жагсаалтад: зарагдаагүйг нь ч шүүж үзнэ. */
function merge(report: ProductReportRow[], products: AdminProduct[]): ReportRow[] {
  const images = new Map(products.map((product) => [product.id, product.images[0] ?? null]));
  const seen = new Set(report.map((row) => row.productId));
  return [...report, ...products.filter((product) => !seen.has(product.id)).map(unsold)]
    .map((row) => ({ ...row, image: images.get(row.productId) ?? null }))
    .sort((a, b) => b.soldAmount - a.soldAmount || b.returnedAmount - a.returnedAmount || a.name.localeCompare(b.name, "mn"));
}

/** Тайлан: барааны мөр хугацаанаас, нийлбэр нь хугацаа ба сонгосон бараанаас хамаарна. `productIds` — таслалаар. */
export function useReport(period: Period, productIds: string) {
  const [rows, setRows] = useState<{ period: Period; report: ProductReportRow[]; products: AdminProduct[] } | null>(null);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [revenue, setRevenue] = useState<{ key: string; data: RevenueReport } | null>(null);
  const [revenueLoading, setRevenueLoading] = useState(true);
  const [revenueError, setRevenueError] = useState<string | null>(null);
  const rowsRequest = useRef(0);
  const revenueRequest = useRef(0);
  /** Барааны жагсаалт хугацаанаас хамаарахгүй: нэг л удаа татна. */
  const products = useRef<AdminProduct[] | null>(null);

  const loadRows = useCallback(async () => {
    const request = ++rowsRequest.current;
    setRowsLoading(true);
    setRowsError(null);
    try {
      const [report, list] = await Promise.all([adminApi.productReport(period, 300), products.current ?? adminApi.products({ page: 1, pageSize: 100 }).then((page) => page.data)]);
      products.current = list;
      if (request === rowsRequest.current) setRows({ period, report, products: list });
    } catch (e) {
      if (request === rowsRequest.current) setRowsError(message(e));
    } finally {
      if (request === rowsRequest.current) setRowsLoading(false);
    }
  }, [period]);
  useEffect(() => {
    const requests = rowsRequest;
    const cancel = deferEffect(() => { void loadRows(); });
    return () => { cancel(); requests.current++; };
  }, [loadRows]);

  const key = `${period}|${productIds}`;
  const loadRevenue = useCallback(async () => {
    const [wanted, ids] = key.split("|") as [Period, string];
    const request = ++revenueRequest.current;
    setRevenueLoading(true);
    setRevenueError(null);
    try {
      const data = await adminApi.revenue(wanted, ids ? ids.split(",") : undefined);
      if (request === revenueRequest.current) setRevenue({ key, data });
    } catch (e) {
      if (request === revenueRequest.current) setRevenueError(message(e));
    } finally {
      if (request === revenueRequest.current) setRevenueLoading(false);
    }
  }, [key]);
  const last = useRef<string | null>(null);
  useEffect(() => {
    const requests = revenueRequest;
    // Бараа дараалан чагтлахад бүрд нь хүсэлт явуулахгүй.
    const picking = last.current !== null && last.current.split("|")[0] === key.split("|")[0] && last.current !== key;
    last.current = key;
    if (!picking) {
      const cancel = deferEffect(() => { void loadRevenue(); });
      return () => { cancel(); requests.current++; };
    }
    const timer = setTimeout(loadRevenue, PICK_WAIT_MS);
    return () => { clearTimeout(timer); requests.current++; };
  }, [key, loadRevenue]);

  const catalog = useMemo(() => (rows ? merge(rows.report, rows.products) : null), [rows]);
  return {
    catalog, rowsFresh: rows?.period === period && !rowsLoading, rowsError, retryRows: loadRows,
    revenue: revenue?.data ?? null, revenueFresh: revenue?.key === key && !revenueLoading, revenueError, retryRevenue: loadRevenue,
  };
}
