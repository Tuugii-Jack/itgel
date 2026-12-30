import type { MouseEvent, ReactNode } from "react";

/** Захиалгын дэлгэрэнгүй рүү. Шинэ цонхонд нээж болох жинхэнэ холбоос; энгийн даралт хүний хуудсандаа буцаж ирнэ. */
export function OrderLink({ id, onOpen, className, children, label }: { id: string; onOpen: (id: string) => void; className?: string; children: ReactNode; label?: string }) {
  const open = (event: MouseEvent) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    onOpen(id);
  };
  return <a href={`/workspace/shop?order=${encodeURIComponent(id)}`} aria-label={label} onClick={open} className={className}>{children}</a>;
}
