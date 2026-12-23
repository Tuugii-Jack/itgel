"use client";

import { useEffect, useState } from "react";
import { createPress, MIN_SHOWN_MS, SHOW_AFTER_MS, type PressPhase } from "@/lib/press";

export function usePress() {
  const [phase, setPhase] = useState<PressPhase>("idle");
  const [press] = useState(() => createPress(setPhase));
  useEffect(() => press.resume(setPhase), [press]);
  return { phase, run: press.run };
}

/** Гаднаас ирсэн «ачаалж байна»: 0.2 секундээс богинод гарахгүй, гарсан бол 0.4 секунд үлдэнэ. */
export function useWaiting(active: boolean): boolean {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    if (active === shown) return;
    const timer = setTimeout(() => setShown(active), active ? SHOW_AFTER_MS : MIN_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [active, shown]);
  return shown;
}
