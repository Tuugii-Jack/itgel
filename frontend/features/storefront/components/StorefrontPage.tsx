"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUpRight } from "lucide-react";
import { RoundBuyers } from "@/components/admin/RoundBuyers";
import { SearchField } from "@/components/admin/SearchField";
import { Section } from "@/components/admin/Section";
import { PageHead } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { buttonClass, Empty, ErrorNote, LinkPending, Notice, Skeleton, Stale, Tabs, Toggle } from "@/components/ui";
import { ProductForm } from "@/features/catalog/components/ProductForm";
import { RoundForm } from "@/features/catalog/components/RoundForm";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminAd } from "@/types";
import { hasImage } from "../ads";
import { isHidden, isLive, shelfOf, type ShelfItem } from "../shelf";
import { useStorefront } from "../useStorefront";
import { AdVisible } from "./AdVisible";
import { ShelfCard, type ShelfAction } from "./ShelfCard";

type Opened = { action: ShelfAction; item: ShelfItem } | { action: "order"; id: string };
const LINKS = [["/workspace/shop/preorders", "Урьдчилсан захиалга"], ["/workspace/shop/products", "Бараа"], ["/workspace/shop/cargo", "Ачаа"]] as const;

/** Дэлгүүрийн нүүр: хэрэглэгч юу харж байгааг харуулж, эндээс шууд гаргаж, нууна. */
export function StorefrontPage() {
  const router = useRouter();
  const [opened, setOpened] = useState<Opened | null>(null);
  const page = useStorefront(!opened);
  const reload = page.load;
  const markChanged = useDeferredReload(reload, !opened);
  const scroll = useRef(0);
  const open = useCallback((action: ShelfAction, item: ShelfItem) => {
    scroll.current = window.scrollY;
    setOpened({ action, item });
  }, []);
  // Барааг засаад буцахад жагсаалт өмнөх байрлалдаа.
  useEffect(() => {
    window.scrollTo(0, opened ? 0 : scroll.current);
  }, [opened]);

  const close = () => setOpened(null);
  const saved = () => { markChanged(); close(); };
  if (opened?.action === "order") return <OrderDetail orderId={opened.id} workspace="shop" onClose={close} onChanged={markChanged} />;
  if (opened?.action === "buyers") return <RoundBuyers roundId={opened.item.round.id} onClose={close} onOpenOrder={(id) => setOpened({ action: "order", id })} />;
  if (opened?.action === "product") return <ProductForm product={opened.item.product} categories={page.categories} backLabel="Буцах" onClose={(changed) => { if (changed) markChanged(); close(); }} onSaved={(result) => {
    // «Хадгалаад захиалга авч эхлэх», «Хадгалаад бэлэн гаргах»: гаргалтын маягт «Бараа» хэсэгт.
    if (result?.release) return router.push(`/workspace/shop/products?release=${encodeURIComponent(result.productId)}${result.release === "ready" ? "&kind=ready" : ""}`);
    saved();
  }} />;
  if (opened) return <RoundForm product={opened.item.product} round={opened.item.round} onClose={close} onSaved={saved} />;
  return <Shop page={page} onOpen={open} />;
}

function Shop({ page, onOpen }: { page: ReturnType<typeof useStorefront>; onOpen: (action: ShelfAction, item: ShelfItem) => void }) {
  const { search, list, categories, ads, fresh, error, load, putRound, putAd } = page;
  const [category, setCategory] = useWorkspaceQuery("category");
  const [as, setAs] = useWorkspaceQuery("as");
  const customer = as === "customer";
  const all = useMemo(() => shelfOf(list?.products ?? [], category), [list, category]);
  const hidden = all.filter(({ round }) => isHidden(round)).length;
  const shown = customer ? all.filter(({ round }) => isLive(round)) : all;
  const groups = [["Захиалгын бараа", shown.filter(({ round }) => round.type === "order")], ["Бэлэн бараа", shown.filter(({ round }) => round.type === "ready")]] as const;
  const more = list ? list.total - list.products.length : 0;
  return (
    <div>
      <PageHead title="Дэлгүүрийн нүүр" hint="Хэрэглэгч яг ингэж харна." back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} actions={<a href="/" target="_blank" rel="noopener noreferrer" className={buttonClass({ variant: "outline", size: "sm" })}><ArrowUpRight className="size-5" aria-hidden />Дэлгүүр нээх</a>} />
      <div className="flex flex-col gap-3.5 lg:gap-5">
        {hidden > 0 && !customer && <Notice tone="warn">{hidden} бараа нуусан байна. Чагтыг тавихад дэлгүүрт шууд гарна.</Notice>}
        {ads ? <Ads ads={customer ? ads.filter((ad) => ad.isActive) : ads} onChanged={putAd} readOnly={customer} /> : !error && <Skeleton className="h-[190px] rounded-[14px] lg:h-[460px]" />}

        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
            <SearchField className="flex-1 basis-[260px] lg:max-w-[420px]" value={search} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Барааны нэрээр хайх" />
            <div className="min-h-11 content-center max-sm:w-full"><Toggle label="Хэрэглэгчийн нүдээр" checked={customer} onChange={(on) => setAs(on ? "customer" : null)} /></div>
          </div>
          <Tabs chips label="Ангилал" className="-mx-4 px-4 md:-mx-6 md:px-6 lg:mx-0 lg:flex-wrap lg:px-0" items={[{ id: "", label: "Бүгд" }, ...categories.map((row) => ({ id: row.id, label: <span className="max-w-[60vw] truncate">{row.name}</span> }))]} value={category} onChange={setCategory} />
          <nav aria-label="Бараа гаргах хэсгүүд" className="flex flex-wrap items-center gap-x-6 text-[15px]">{LINKS.map(([href, label]) => <Link key={href} href={href} prefetch={false} className="press relative flex min-h-11 items-center font-medium text-secondary underline underline-offset-3">{label}<LinkPending /></Link>)}</nav>
        </div>

        {error && <ErrorNote onRetry={load}>{error}</ErrorNote>}
        <Stale busy={list !== null && !fresh && !error}>
          {!list ? !error && <Grid>{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[330px] rounded-[14px] lg:h-[510px]" />)}</Grid>
            : shown.length === 0 ? <Empty>{search.trim() || category ? "Бараа олдсонгүй." : customer ? "Хэрэглэгчид харагдах бараа алга." : "Дэлгүүрт бараа алга. «Урьдчилсан захиалга», «Бэлэн бараа»-наас нэмнэ үү."}</Empty>
            : (
              // Шүүж байхад хуучин картыг дарж, өөр бараа нуухгүй.
              <div inert={!fresh} className="flex flex-col gap-6 lg:gap-8">
                {groups.map(([title, items]) => items.length > 0 && (
                  <section key={title}>
                    <h2 className="mt-0 mb-3 flex items-baseline gap-2 text-[19px] leading-tight font-bold text-secondary lg:text-[20px]">{title}<span className="tnum text-[15px] font-medium text-ink-2">{items.length}</span></h2>
                    <Grid>{items.map(({ round, product }) => <ShelfCard key={round.id} round={round} product={product} onChanged={putRound} onOpen={onOpen} />)}</Grid>
                  </section>
                ))}
              </div>
            )}
        </Stale>
        {more > 0 && <p className="m-0 text-center text-[15px] text-ink-2">{list!.total} барааны эхний {list!.products.length} харагдаж байна. Бусдыг нь нэрээр хайж олно.</p>}
      </div>
    </div>
  );
}

const Grid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:gap-4 2xl:grid-cols-4">{children}</div>;

function Ads({ ads, onChanged, readOnly }: { ads: AdminAd[]; onChanged: (ad: AdminAd) => void; readOnly: boolean }) {
  return (
    <Section title="Зар" aside={<Link href="/workspace/shop/ads" prefetch={false} className={buttonClass({ variant: "outline", size: "sm" })}>Зар засах<LinkPending /></Link>}>
      {ads.length === 0 ? <p className="m-0 text-[15px] text-ink-2">Харагдаж буй зар алга.</p> : (
        <div className={`grid gap-x-3 gap-y-4 lg:gap-x-4 ${ads.length > 1 ? "grid-cols-2" : ""}`}>
          {ads.map((ad) => (
            <div key={ad.id} data-ad={ad.title} className="min-w-0">
              <ProductImage src={hasImage(ad) ? ad.imageUrl : null} alt={ad.title || "Зар"} className={`aspect-[3/1] w-full rounded-[12px] ${ad.isActive ? "" : "opacity-50"}`} />
              {!readOnly && <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4"><span className="min-w-0 flex-1 basis-[160px] text-[15px] text-ink-2 wrap-anywhere">{ad.title || "Нэргүй зар"}</span><AdVisible ad={ad} onChanged={onChanged} /></div>}
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
