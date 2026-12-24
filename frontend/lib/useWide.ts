import { useSyncExternalStore } from "react";

const query = "(min-width: 1024px)";
const subscribe = (listener: () => void) => {
  const media = window.matchMedia(query);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};

/** Хажуугийн цэстэй өргөн дэлгэц. Урт жагсаалтын хүснэгт, картыг давхар зурахгүй: аль нэг нь л DOM-д байна. */
export const useWide = (): boolean => useSyncExternalStore(subscribe, () => window.matchMedia(query).matches, () => true);
