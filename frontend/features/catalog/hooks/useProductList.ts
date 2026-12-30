import { useEffect, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { appendPage, recallList, rememberList } from "../listMemory";
import { toSection, type SectionData } from "../sections";
import { useAtStart } from "@/lib/useStarting";

const messageOf = (error: unknown) => (error instanceof ApiError ? error.message : "Бараа ачаалж чадсангүй.");

/**
 * Нэг төрлийн барааны жагсаалт. Ангилал солигдоход хуучин нь `refreshing` болж үлдэнэ.
 * `initial` — серверээс ирсэн, ангилалгүй эхний хуудас: түүнийг хөтөч дахин татахгүй.
 */
export function useProductList({ type, category, pageSize, initial }: {
  type: "order" | "ready";
  category: string | null;
  pageSize: number;
  initial: SectionData | null;
}) {
  const key = `${type}:${pageSize}:${category ?? ""}`;
  const known = (): SectionData | null => recallList(key) ?? (category === null ? initial : null);
  const [shown, setShown] = useState<{ key: string; data: SectionData } | null>(() => {
    const data = known();
    return data && { key, data };
  });
  const [failed, setFailed] = useState<{ key: string; message: string } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const fetchPage = async (page: number, since?: string) =>
    toSection(
      await api.products({ type, category: category ?? undefined, page, pageSize, sort: type === "order" ? "closing" : undefined, since }),
      page,
    );

  const current = shown?.key === key;
  useEffect(() => {
    if (current) return;
    let alive = true;
    Promise.resolve(known() ?? fetchPage(1)).then(
      (data) => {
        rememberList(key, data);
        if (alive) setShown({ key, data });
      },
      (error) => {
        if (alive) setFailed({ key, message: messageOf(error) });
      },
    );
    return () => {
      alive = false;
    };
    // known, fetchPage хоёр зөвхөн key-ээс хамаарна.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, current, attempt]);

  const error = failed?.key === key ? failed.message : null;
  /** Товчны handler: Promise нь дуустал «Цааш үзэх» өөрөө хүлээнэ. */
  const loadMore = async () => {
    if (!shown || !current) return;
    setFailed(null);
    try {
      const data = appendPage(shown.data, await fetchPage(shown.data.page + 1));
      rememberList(key, data);
      setShown((prev) => (prev?.key === key ? { key, data } : prev));
    } catch (failure) {
      setFailed({ key, message: messageOf(failure) });
    }
  };
  // Нуугдмал бараа эхлэх мөчид: нээсэн бүх хуудсыг нь шинэчилнэ, байрлал хэвээр.
  useAtStart(current ? shown.data.nextStartAt : null, async (since) => {
    const pages = await Promise.all(Array.from({ length: shown?.data.page ?? 1 }, (_, i) => fetchPage(i + 1, since)));
    const data = pages.reduce(appendPage);
    rememberList(key, data);
    setShown((prev) => (prev?.key === key ? { key, data } : prev));
  });
  const retry = () => {
    setFailed(null);
    setAttempt((n) => n + 1);
  };

  return {
    /** Өөр ангиллын жагсаалт алдааны дор «энэ ангиллынх» мэт үлдэхгүй. */
    data: shown && (current || !error) ? shown.data : null,
    refreshing: Boolean(shown) && !current && !error,
    error,
    retry: current ? loadMore : retry,
    loadMore,
  };
}
