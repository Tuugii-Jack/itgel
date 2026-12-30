import { request } from "./api/client";
import { tickClosing } from "./useClosing";

/**
 * Серверийн цаг. Утасны цаг буруу байж болно, харин захиалгыг сервер өөрийнхөө цагаар нээдэг: товч түүнээс эрт идэвхжвэл
 * татгалзсан хариу, хожуу бол барааг алдана. Зөвхөн эхлээгүй бараатай хуудас нээлттэй байхад асууна.
 */
const RETRY_MS = 5_000;
/** Серверийн цаг − энэ төхөөрөмжийн цаг. Хариу замдаа явсан хугацаагаар хоцорно: хэзээ ч түрүүлэхгүй. */
let ahead = 0;
/** Нэг удаа асууж дууссан: түүнээс өмнө «эхлээгүй» гэсэн серверийн үгэнд итгэнэ. */
let asked = false;
let asking = false;
let watchers = 0;
let retry: ReturnType<typeof setTimeout> | undefined;

/** `null` — хараахан мэдэхгүй. */
export const serverNow = (): number | null => (asked ? Date.now() + ahead : null);

async function ask(): Promise<void> {
  if (asking) return;
  asking = true;
  clearTimeout(retry);
  try {
    const now = Date.parse((await request<{ now: string }>("/time")).data.now);
    if (Number.isNaN(now)) throw new Error("time");
    ahead = now - Date.now();
  } catch {
    // Асууж чадаагүй бол төхөөрөмжийн цагаар үргэлжилнэ: захиалгыг сервер өөрөө шалгадаг.
    if (watchers > 0) retry = setTimeout(ask, RETRY_MS);
  }
  asked = true;
  asking = false;
  tickClosing();
}

/** Унтаж сэрсэн, цагаа зассан утас: буцаж ороход дахин асууна. */
const back = () => { if (document.visibilityState === "visible") void ask(); };

export function watchServerTime(): () => void {
  if (++watchers === 1) {
    document.addEventListener("visibilitychange", back);
    void ask();
  }
  return () => {
    if (--watchers > 0) return;
    document.removeEventListener("visibilitychange", back);
    clearTimeout(retry);
  };
}
