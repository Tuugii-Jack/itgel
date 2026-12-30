import { useEffect, type RefObject } from "react";

/** Утасны доод тогтмол самбарын өндөр (`--page-bar`). Мэдэгдэл гарахад өсдөг: хуудас түүгээр доод зайгаа авч, агуулга самбарын ард үлдэхгүй. */
export function useBarHeight(bar: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--page-bar", `${bar.current?.offsetHeight ?? 0}px`));
    if (bar.current) observer.observe(bar.current);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--page-bar");
    };
  }, [bar]);
}
