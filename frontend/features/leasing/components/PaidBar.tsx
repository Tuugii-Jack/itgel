/** Төлсөн хувийн зурвас. Дүн нь хажууд бичвэрээр заавал гарна. */
export function PaidBar({ paid, total, className = "h-2.5" }: { paid: number; total: number; className?: string }) {
  const share = total > 0 ? Math.min(100, Math.max(0, (paid / total) * 100)) : 0;
  return <span aria-hidden className={`block overflow-hidden rounded-full bg-line ${className}`}><span className="block h-full bg-primary" style={{ width: `${share}%` }} /></span>;
}
