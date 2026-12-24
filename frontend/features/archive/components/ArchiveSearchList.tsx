import type { MouseEvent, ReactNode } from "react";
import { SearchField } from "@/components/admin/SearchField";
import { ProductImage } from "@/components/ProductImage";
import { Badge, Empty, ErrorNote, Skeleton, Stale } from "@/components/ui";
import { NextIcon } from "@/components/ui/icons";
import { adminApi } from "@/lib/api";
import { customerNameLabel, phoneLabel } from "@/lib/format";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { useKeyed } from "../hooks/useKeyed";

const search = (q: string) => adminApi.archiveSearch(q);

/** Архиваас бараа, хэрэглэгч хайх. Устгасныг ч олно. */
export function ArchiveSearchList({ tab, onOpen }: { tab: "product" | "customer"; onOpen: (id: string) => void }) {
  const [q] = useWorkspaceQuery("q", "", true);
  const wanted = q.trim();
  const { data, fresh, error, retry } = useKeyed(wanted || null, search, 350);
  const product = tab === "product";
  const row = "press relative flex min-h-[72px] items-center gap-3 px-4 py-3 text-ink no-underline hover:bg-surface active:bg-primary-soft lg:px-5";
  const link = (id: string, children: ReactNode) => {
    const open = (event: MouseEvent) => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
      event.preventDefault();
      onOpen(id);
    };
    return <li key={id} className="min-w-0 border-t border-line first:border-t-0"><a href={`/workspace/shop/archive?tab=${tab}&item=${encodeURIComponent(id)}`} onClick={open} className={row}>{children}<span className="shrink-0 text-ink-2"><NextIcon /></span></a></li>;
  };
  const list = data && (product
    ? data.products.map((entry) => link(entry.id, <>
        <ProductImage src={entry.image} alt="" className="size-[52px] shrink-0 rounded-[8px]" />
        <span className="min-w-0 flex-1"><span className="block text-[17px] leading-[1.3] font-bold wrap-anywhere">{entry.name}</span><span className="tnum block text-[15px] text-ink-2">{entry.roundCount} гаргалт</span></span>
        {entry.deleted && <Badge>Устгасан</Badge>}
      </>))
    : data.customers.map((entry) => link(entry.id, <>
        <span className="min-w-0 flex-1"><span className="block text-[17px] leading-[1.3] font-bold wrap-anywhere">{customerNameLabel(entry.name)}</span><span className="tnum block text-[15px] text-ink-2">{phoneLabel(entry.phone)}</span></span>
        <span className="tnum shrink-0 text-[15px]">{entry.orderCount} захиалга</span>
      </>)));
  return (
    <div className="flex flex-col gap-3.5">
      <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder={product ? "Барааны нэрээр хайх" : "Нэр эсвэл утсаар хайх"} />
      {error && <ErrorNote onRetry={retry}>{error}</ErrorNote>}
      {!wanted ? <Empty>{product ? "Барааны нэрээ бичнэ үү." : "Нэр эсвэл утсаа бичнэ үү."}</Empty>
        : list ? <Stale busy={!fresh && !error}>{list.length === 0 ? <Empty>{product ? "Бараа олдсонгүй." : "Хэрэглэгч олдсонгүй."}</Empty> : <ul className="m-0 list-none overflow-clip rounded-[14px] border border-line bg-bg p-0">{list}</ul>}</Stale>
        : !error && <div aria-hidden className="flex flex-col gap-2.5">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[72px] rounded-[14px]" />)}</div>}
    </div>
  );
}
