"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { AdBanner } from "@/components/AdBanner";
import { ReadyProductRow } from "@/components/ProductCard";
import { Button, buttonClass, Empty, ErrorNote, LinkPending, Skeleton, Stale, Tabs } from "@/components/ui";
import { BoxIcon, TruckIcon } from "@/components/ui/icons";
import { api, ApiError } from "@/lib/api";
import { LEAD_TIME } from "@/lib/shopFacts";
import { useCategoryParam } from "../../hooks/useCategoryParam";
import { useProductList } from "../../hooks/useProductList";
import { toSection, type HomeCatalog } from "../../sections";
import { ShopError } from "../ShopStates";
import { ProductGrid, ProductGridSkeleton } from "../ProductGrid";
import { Hero, HERO_TITLE } from "./Hero";
import { HowItArrives } from "./HowItArrives";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 md:px-6";
/** Нүүрэнд эхний хэд нь л харагдана, үлдсэн нь /order дээр. */
const ORDER_PREVIEW = 6;
const READY_PAGE = 20;

/** `initial` — серверээс ирсэн өгөгдөл. API хариу өгөөгүй үед л хөтөч өөрөө татна. */
export function HomePage({ initial }: { initial: HomeCatalog | null }) {
  const [home, setHome] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (home) return;
    let alive = true;
    api.home().then(
      (next) => alive && setHome(next),
      (failure) => alive && setError(failure instanceof ApiError ? failure.message : "Ачаалж чадсангүй."),
    );
    return () => {
      alive = false;
    };
  }, [home, attempt]);

  if (home) return <HomeContent home={home} />;
  if (!error) return <HomeSkeleton />;
  return (
    <ShopError detail={error} onRetry={() => {
      setError(null);
      setAttempt((n) => n + 1);
    }} />
  );
}

function HomeContent({ home }: { home: HomeCatalog }) {
  // Өгөгдөл хожуу ирсэн бол `/#ready`-ийн газар хуудас нээгдэхэд хараахан байгаагүй.
  useEffect(() => {
    if (window.location.hash) document.getElementById(window.location.hash.slice(1))?.scrollIntoView();
  }, []);
  const [category, setCategory] = useCategoryParam();
  const [first] = useState(() => ({ order: toSection(home.order), ready: toSection(home.ready) }));
  const order = useProductList({ type: "order", category, pageSize: ORDER_PREVIEW, initial: first.order });
  const ready = useProductList({ type: "ready", category, pageSize: READY_PAGE, initial: first.ready });

  const orders = order.data?.items.slice(0, ORDER_PREVIEW) ?? [];
  const inStock = ready.data?.items ?? [];
  const allHref = category ? `/order?category=${encodeURIComponent(category)}` : "/order";
  /** Ангилалгүй үед тэр төрлийн бараа огт байгаа эсэх: байхгүй бол карт, товчийг нь нуна. */
  const has = { order: first.order.items.length > 0, ready: first.ready.items.length > 0 };
  const nothing = order.data && ready.data && !order.refreshing && !ready.refreshing && orders.length === 0 && inStock.length === 0;

  return (
    <>
      {category === null && (home.ads.length > 0 ? (
        <div className={`${WRAP} pt-1 md:pt-6`}>
          <h1 className="sr-only">{HERO_TITLE}</h1>
          <AdBanner ads={home.ads} />
        </div>
      ) : (
        <Hero product={first.order.items.find((product) => product.images[0])} has={has} />
      ))}

      {category === null && (has.order || has.ready) && (
        <nav aria-label="Барааны төрөл" className="grid grid-cols-2 gap-3 p-4 md:hidden">
          {has.order && <TypeCard href="#order" tone="bg-primary-soft text-secondary" note="text-ink-2" icon={<TruckIcon />} title="Захиалгын бараа" hint={`${LEAD_TIME} ирнэ`} />}
          {has.ready && <TypeCard href="#ready" tone="bg-ok-bg text-ok" note="text-ok" icon={<BoxIcon />} title="Бэлэн бараа" hint="Шууд авах боломжтой" />}
        </nav>
      )}

      <Tabs
        chips
        label="Барааны ангилал"
        className={`${WRAP} pt-1 pb-3 md:pt-8 md:pb-0`}
        items={[{ id: "", label: "Бүгд" }, ...home.categories.map((c) => ({ id: c.id, label: c.name }))]}
        value={category ?? ""}
        onChange={(id) => setCategory(id || null)}
      />

      {(order.error ?? ready.error) && (
        <div className={`${WRAP} pt-5`}>
          <ErrorNote onRetry={() => Promise.all([order.error && order.retry(), ready.error && ready.retry()])}>{order.error ?? ready.error}</ErrorNote>
        </div>
      )}
      {nothing && (
        <Empty>
          {category ? "Энэ ангилалд одоогоор бараа алга." : "Одоогоор бараа алга."}
          {category && <Button variant="outline" onClick={() => setCategory(null)}>Бүх барааг үзэх</Button>}
        </Empty>
      )}

      {(orders.length > 0 || order.refreshing) && (
        <Stale busy={order.refreshing} className={`${WRAP} scroll-mt-4 pt-5 lg:pt-[52px]`}>
          <section id="order" className="scroll-mt-4">
            <SectionHead title="Захиалгын бараа" hint={`${LEAD_TIME} ирнэ`}>
              <Link href={allHref} className="press relative -my-2.5 py-3 text-[15px] font-semibold text-secondary underline underline-offset-3 lg:text-[17px]">
                Бүгд
                <LinkPending />
              </Link>
            </SectionHead>
            <ProductGrid products={orders} />
            {(order.data?.total ?? 0) > ORDER_PREVIEW && (
              <div className="pt-8 text-center">
                <Link href={allHref} prefetch={false} className={`${buttonClass({ variant: "outline" })} max-md:w-full`}>
                  Бүгдийг үзэх
                  <LinkPending />
                </Link>
              </div>
            )}
          </section>
        </Stale>
      )}

      {(inStock.length > 0 || ready.refreshing) && (
        <Stale busy={ready.refreshing} className={`${WRAP} pt-10 lg:pt-[76px]`}>
          <section id="ready" className="scroll-mt-4">
            <SectionHead title="Бэлэн бараа" hint="Шууд авах боломжтой" />
            <div className="grid gap-4 md:grid-cols-2 md:gap-x-10 md:gap-y-8">
              {inStock.map((product) => <ReadyProductRow key={product.id} product={product} />)}
            </div>
            {ready.data && ready.data.items.length < ready.data.total && (
              <div className="pt-8 text-center">
                <Button variant="outline" className="max-md:w-full" busyText="Ачаалж байна…" onClick={ready.loadMore}>Цааш үзэх</Button>
              </div>
            )}
          </section>
        </Stale>
      )}

      {/* Толгойн «Бэлэн бараа» холбоос үргэлж байдаг: дарсан хүнд хариу өгнө. */}
      {category === null && ready.data && inStock.length === 0 && (
        <section id="ready" className={`${WRAP} scroll-mt-4 pt-10 lg:pt-[76px]`}>
          <SectionHead title="Бэлэн бараа" hint="" />
          <p className="m-0 text-[17px] text-ink-2">Одоогоор бэлэн бараа алга. Захиалгын бараанаас сонгоорой.</p>
        </section>
      )}

      <HowItArrives />
    </>
  );
}

function TypeCard({ href, tone, note, icon, title, hint }: { href: string; tone: string; note: string; icon: ReactNode; title: string; hint: string }) {
  return (
    <a href={href} className={`press flex flex-col gap-1 rounded-[16px] p-4 no-underline [&>svg]:size-7 ${tone}`}>
      {icon}
      <span className="mt-1.5 text-[17px] leading-[1.2] font-bold">{title}</span>
      <span className={`text-[14px] ${note}`}>{hint}</span>
    </a>
  );
}

function SectionHead({ title, hint, children }: { title: string; hint: string; children?: ReactNode }) {
  return (
    <div className="mb-4 flex items-baseline justify-between gap-x-5 lg:mb-[26px]">
      <h2 className="m-0 text-[25px] leading-[1.15] font-extrabold tracking-[-0.02em] text-secondary lg:text-[36px] lg:tracking-[-0.03em]">{title}</h2>
      <span className="ml-auto hidden text-[17px] text-ink-2 md:inline">{hint}</span>
      {children}
    </div>
  );
}

function HomeSkeleton() {
  return (
    <>
      <div className={`${WRAP} pt-1 md:pt-6`}>
        <Skeleton className="aspect-[2/1] w-full rounded-[14px] sm:aspect-[2.4/1] lg:aspect-[3/1]" />
      </div>
      <div className="grid grid-cols-2 gap-3 p-4 md:hidden">
        <Skeleton className="h-[120px] rounded-[16px]" />
        <Skeleton className="h-[120px] rounded-[16px]" />
      </div>
      <div className={`${WRAP} flex gap-2 overflow-hidden pt-1 pb-3 md:pt-8`}>
        {["w-16", "w-40", "w-32", "w-36"].map((width) => <Skeleton key={width} className={`h-11 shrink-0 rounded-full ${width}`} />)}
      </div>
      <div className={`${WRAP} pt-5 lg:pt-[52px]`}>
        <Skeleton className="mb-4 h-[29px] w-56 lg:mb-[26px] lg:h-[41px]" />
        <ProductGridSkeleton />
      </div>
    </>
  );
}
