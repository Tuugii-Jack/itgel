import { useSyncExternalStore } from "react";

const watch = (min: number) => {
  const query = `(min-width: ${min}px)`;
  return {
    subscribe: (listener: () => void) => {
      const media = window.matchMedia(query);
      media.addEventListener("change", listener);
      return () => media.removeEventListener("change", listener);
    },
    read: () => window.matchMedia(query).matches,
  };
};
const MENU = watch(1024);
/** Гурван товчтой мөр 1024–1199 px дээр хүснэгтэд багтахгүй: тэнд хоёр баганатай карт. */
const ROOMY = watch(1200);

/** Хажуугийн цэстэй өргөн дэлгэц. Урт жагсаалтын хүснэгт, картыг давхар зурахгүй: аль нэг нь л DOM-д байна. `roomy` — үйлдэл олонтой хүснэгтэд. */
export const useWide = (roomy = false): boolean => {
  const { subscribe, read } = roomy ? ROOMY : MENU;
  return useSyncExternalStore(subscribe, read, () => true);
};
