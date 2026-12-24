import { useEffect, useRef } from "react";

/** Жагсаалт дээрээс маягт руу ороод буцахад гүйлгэсэн байрлал нь хэвээр. Маягт дээрээсээ эхэлнэ. */
export function useKeepScroll(visible: boolean) {
  const scroll = useRef(0);
  useEffect(() => {
    // Хөтөч бүр `scrollTo`-оос юм буцааж болзошгүй: cleanup болгож өгөхгүй.
    window.scrollTo(0, visible ? scroll.current : 0);
    if (!visible) return;
    const remember = () => { scroll.current = window.scrollY; };
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [visible]);
}
