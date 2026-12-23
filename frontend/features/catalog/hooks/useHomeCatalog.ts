import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { EMPTY_SECTION, toSection, type HomeCatalog, type SectionData } from "../sections";

export const ORDER_PREVIEW = 8;
export const PAGE_SIZE = 20;

/** `initial` — серверээс ирсэн өгөгдөл. Байвал хөтөч дахин татахгүй. */
export function useHomeCatalog(initial: HomeCatalog | null) {
  const [home, setHome] = useState(initial);
  const [orderData, setOrderData] = useState<SectionData>(() =>
    initial ? toSection(initial.order) : EMPTY_SECTION,
  );
  const [readyData, setReadyData] = useState<SectionData>(() =>
    initial ? toSection(initial.ready) : EMPTY_SECTION,
  );

  const [category, setCategory] = useState<string | null>(null);
  const [booting, setBooting] = useState(!initial);
  const [loading, setLoading] = useState(!initial);
  const [moreLoading, setMoreLoading] = useState<"order" | "ready" | null>(
    null,
  );
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (initial) return;
    let alive = true;
    (async () => {
      setBooting(true);
      setLoading(true);
      setError(null);
      try {
        const next = await api.home();
        if (!alive) return;
        setHome(next);
        setOrderData(toSection(next.order));
        setReadyData(toSection(next.ready));
      } catch (e) {
        if (alive) {
          setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
        }
      } finally {
        if (alive) {
          setLoading(false);
          setBooting(false);
        }
      }
    })();
    return () => {
      alive = false;
    };
  }, [initial]);

  const skipCategoryReload = useRef(true);

  const fetchSection = useCallback(
    async (type: "order" | "ready", page: number, pageSize = PAGE_SIZE) => {
      const result = await api.products({
        type,
        category: category ?? undefined,
        page,
        pageSize,
        sort: type === "order" ? "closing" : undefined,
      });

      return toSection(result, page);
    },
    [category],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);

    try {
      const [order, ready] = await Promise.all([
        fetchSection("order", 1, ORDER_PREVIEW),
        fetchSection("ready", 1),
      ]);

      setOrderData(order);
      setReadyData(ready);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Бараа ачаалж чадсангүй.");
    } finally {
      setLoading(false);
    }
  }, [fetchSection]);

  useEffect(() => {
    if (booting) return;
    if (skipCategoryReload.current) {
      skipCategoryReload.current = false;
      return;
    }
    void load();
  }, [booting, load]);

  const loadMore = async (type: "order" | "ready") => {
    const data = type === "order" ? orderData : readyData;

    const set = type === "order" ? setOrderData : setReadyData;

    setMoreLoading(type);

    try {
      const next = await fetchSection(type, data.page + 1);

      set({
        ...next,
        items: [...data.items, ...next.items],
      });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Бараа ачаалж чадсангүй.");
    } finally {
      setMoreLoading(null);
    }
  };

  const nothing =
    !loading && orderData.items.length === 0 && readyData.items.length === 0;

  const filtering = category !== null;

  return {
    store: home?.store ?? null,
    ads: home?.ads ?? [],
    categories: home?.categories ?? [],
    orderData,
    readyData,
    category,
    setCategory,
    booting,
    loading,
    moreLoading,
    error,
    loadMore,
    nothing,
    filtering,
  };
}
