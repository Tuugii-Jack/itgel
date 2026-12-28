/**
 * Дарсан товч алга болж, оронд нь өөр хуудас гарах газарт: үргэлжилсэн даралт шинэ хуудасны зүйлийг нээхгүй.
 * Гарын товчлуураар дарсныг (`detail` 0) хориглохгүй.
 */
export function ignoreTaps(ms: number) {
  const stop = (event: MouseEvent) => {
    if (event.detail === 0) return;
    event.preventDefault();
    event.stopPropagation();
  };
  window.addEventListener("click", stop, true);
  window.setTimeout(() => window.removeEventListener("click", stop, true), ms);
}
