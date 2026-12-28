"use client";

import { useEffect, useState } from "react";

/**
 * Асуулт нээгдээд хэсэг хугацаа өнгөрсөн эсэх. «Үргэлжлүүлэх»-ийг давхар дарахад хоёр дахь даралт нь яг тэр байранд гарч ирсэн
 * «Тийм» дээр бууж, хүн уншаагүй байхад мөнгө бүртгэгддэг: тэр хүртэл «Тийм» түгжээтэй.
 */
export function useSettled(open: boolean, ms = 700): boolean {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!open) return;
    const timer = setTimeout(() => setSettled(true), ms);
    return () => { clearTimeout(timer); setSettled(false); };
  }, [open, ms]);
  return open && settled;
}
