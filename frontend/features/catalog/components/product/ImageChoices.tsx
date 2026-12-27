"use client";

import { ProductImage } from "@/components/ProductImage";
import { Pressable } from "@/components/ui";

/**
 * Зурагтай сонголт: өнгө, код. Нэр нь зургийнхаа доор. Зургийн байр тогтмол тул зураг ирээгүй байхад ч товч дарагдана,
 * хуудас үсрэхгүй. Авч болохгүй утга бүдэг зурагтай, «Дууссан» эсвэл «Байхгүй» гэж бичээстэй үлдэнэ.
 */
export function ImageChoices({ options, value, onChange }: {
  options: { value: string; image: string | null; gone: "Дууссан" | "Байхгүй" | null }[];
  value: string | null;
  onChange: (value: string) => void;
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(82px,1fr))] gap-2 lg:grid-cols-[repeat(auto-fill,minmax(96px,1fr))]">
      {options.map((option) => {
        const active = option.value === value && !option.gone;
        return (
          <Pressable
            key={option.value}
            aria-pressed={active}
            disabled={option.gone !== null}
            onClick={() => onChange(option.value)}
            className={`flex min-w-0 flex-col overflow-hidden rounded-[12px] border-2 text-center text-[14px] leading-tight font-semibold lg:text-[15px]
              ${option.gone ? "border-line bg-surface text-ink-2" : active ? "border-secondary bg-primary-soft" : "border-[#d6d3d1] bg-bg active:bg-primary-soft"}`}
          >
            <ProductImage src={option.image} alt="" sizes="110px" className={`aspect-square w-full ${option.gone ? "opacity-40 grayscale" : ""}`} />
            <span className="flex w-full flex-1 flex-col items-center justify-center px-0.5 py-1.5 lg:px-1">
              <span className="max-w-full wrap-anywhere">{option.value}</span>
              {option.gone && <span className={`text-[13px] font-medium ${option.gone === "Дууссан" ? "text-danger" : ""}`}>{option.gone}</span>}
            </span>
          </Pressable>
        );
      })}
    </div>
  );
}
