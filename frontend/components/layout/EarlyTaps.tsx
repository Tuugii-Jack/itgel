"use client";

import { useEffect } from "react";

/**
 * Кэшлэгдсэн хуудас шууд харагддаг ч удаан утсан дээр JS нь 2–3 секунд хожуу ажилладаг: тэр завсар
 * дарсан «Сагсанд хийх» чимээгүй алдагддаг байсан. Сүүлд дарсан товчийг санаж, бэлэн болмогц нэг удаа дарна.
 */
declare global {
  interface Window {
    earlyTap?: { button?: HTMLButtonElement };
  }
}

export function EarlyTaps() {
  useEffect(() => {
    const button = window.earlyTap?.button;
    window.earlyTap = undefined;
    if (!button) return;
    button.style.opacity = "";
    if (button.isConnected) button.click();
  }, []);
  return null;
}
