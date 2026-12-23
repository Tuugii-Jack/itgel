import { useSearchParams } from "next/navigation";
import { useCallback, useSyncExternalStore } from "react";

const never = () => () => {};

/** Сонгосон ангилал URL-д байна: дахин ачаалах, буцах, холбоос хуваалцахад хэвээр. */
export function useCategoryParam() {
  const searchParams = useSearchParams();
  // Кэшлэгдсэн HTML ангилалгүй гардаг тул ?category=-г hydrate хийсний дараа л хэрэглэнэ.
  const hydrated = useSyncExternalStore(never, () => true, () => false);
  const setCategory = useCallback((id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("category", id);
    else url.searchParams.delete("category");
    url.hash = "";
    window.history.replaceState(null, "", url);
  }, []);
  return [hydrated ? searchParams.get("category") : null, setCategory] as const;
}
