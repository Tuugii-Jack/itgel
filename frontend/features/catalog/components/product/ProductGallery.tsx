"use client";

import { useEffect, useRef, useState } from "react";
import { ProductImage } from "@/components/ProductImage";
import { Pressable } from "@/components/ui";

/**
 * Утсанд хажуу тийш гүйлгэнэ, компьютерт доорх жижиг зургаар солино. Зураг бүр нэг л удаа татагдана.
 * `wanted` — сонгосон өнгө, кодын зураг: солигдох бүрд түүнийг харуулна. Зөвхөн зургийн мөр гүйнэ, хуудас хөдлөхгүй.
 */
export function ProductGallery({ images, alt, wanted }: { images: readonly string[]; alt: string; wanted?: { url: string } | null }) {
  const list = images.length > 0 ? images : [null];
  const [active, setActive] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const show = (index: number) => {
    const el = strip.current;
    el?.scrollTo({ left: index * el.clientWidth });
    setActive(index);
  };
  useEffect(() => {
    const el = strip.current, index = wanted ? images.indexOf(wanted.url) : -1;
    if (el && index >= 0) el.scrollTo({ left: index * el.clientWidth });
  }, [wanted, images]);
  return (
    <div className="min-w-0">
      <div className="relative">
        <div
          ref={strip}
          role="group"
          aria-label={`${alt}, ${list.length} зураг`}
          tabIndex={list.length > 1 ? 0 : undefined}
          onScroll={({ currentTarget: el }) => setActive(Math.round(el.scrollLeft / Math.max(1, el.clientWidth)))}
          className="no-scrollbar flex snap-x snap-mandatory overflow-x-auto bg-surface-2 lg:rounded-[22px]"
        >
          {list.map((src, i) => (
            <ProductImage key={i} src={src} alt={i === 0 ? alt : `${alt}, ${i + 1}`} eager={i === 0} sizes="(min-width: 1024px) 560px, 100vw" className="aspect-square w-full shrink-0 snap-center object-cover" />
          ))}
        </div>
        {list.length > 1 && (
          <span aria-hidden className="tnum absolute right-3 bottom-3 rounded-full bg-ink px-3 py-1 text-[14px] leading-[1.4] font-semibold text-white lg:hidden">
            {active + 1} / {list.length}
          </span>
        )}
      </div>
      {list.length > 1 && (
        <div className="mt-3.5 hidden grid-cols-5 gap-3 lg:grid">
          {list.map((src, i) => (
            <Pressable
              key={i}
              aria-label={`Зураг ${i + 1}`}
              aria-pressed={i === active}
              onClick={() => show(i)}
              className={`overflow-hidden rounded-[14px] border-[3px] ${i === active ? "border-secondary" : "border-transparent hover:border-primary-muted"}`}
            >
              <ProductImage src={src} alt="" sizes="110px" className="aspect-square w-full rounded-[10px] object-cover" />
            </Pressable>
          ))}
        </div>
      )}
    </div>
  );
}
