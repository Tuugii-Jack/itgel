"use client";
import { useRef, type ComponentProps } from "react";
import { Search, X } from "lucide-react";
import { IconButton, Input } from "@/components/ui";
export function SearchField({ className = "", ...props }: ComponentProps<typeof Input>) {
  const input = useRef<HTMLInputElement>(null);
  return <div className={`relative min-w-0 ${className}`}>
    <Search className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-ink-2" aria-hidden="true" />
    <Input {...props} className="w-full pl-11 pr-12" inputRef={input} autoComplete="off" enterKeyHint="search" aria-label={props["aria-label"] ?? props.placeholder ?? "Хайх"} />
    {/* IconButton өөрөө `relative`: байрлалыг нь гаднаас нь өгнө. */}
    {props.value && <span className="absolute top-1/2 right-1 -translate-y-1/2"><IconButton label="Хайлтыг цэвэрлэх" onClick={() => { props.onChange(""); input.current?.focus(); }}><X className="size-5" aria-hidden="true" /></IconButton></span>}
  </div>;
}
