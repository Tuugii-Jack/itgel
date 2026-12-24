"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPress, MIN_SHOWN_MS, SHOW_AFTER_MS, type PressPhase } from "@/lib/press";

export function usePress() {
  // Объект нь мэдэгдэл бүрд шинэ: маш хурдан дууссан үйлдэлд ч дэлгэц шинэчлэгдэж, түгжээ тайлагдана.
  const [state, setState] = useState<{ phase: PressPhase }>({ phase: "idle" });
  const [notify] = useState(() => (phase: PressPhase) => setState({ phase }));
  const [press] = useState(() => createPress(notify));
  useEffect(() => press.resume(notify), [press, notify]);
  /**
   * Хариу ирсэн ч дэлгэц шинэчлэгдээгүй агшинд товч хуучин үйлдлээ барьж байдаг: тэр үед дарвал давтагдана.
   * Тиймээс түгжээг хариу ирэхэд биш, шинэ дэлгэц гарсны дараа тайлна.
   */
  const locked = useRef(false);
  useLayoutEffect(() => {
    if (state.phase === "idle" || state.phase === "done") locked.current = false;
  }, [state]);
  const run = useCallback((handler: () => unknown) => {
    if (locked.current) return undefined;
    const result = press.run(handler);
    if (result) locked.current = true;
    return result;
  }, [press]);
  return { phase: state.phase, run };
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
