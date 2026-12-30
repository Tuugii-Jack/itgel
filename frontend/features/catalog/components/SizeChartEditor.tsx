"use client";

import { ChevronDown, Plus, X } from "lucide-react";
import { Button, IconButton, Input } from "@/components/ui";
import type { SizeChartRow } from "@/types";

const COLUMNS = [["size", "Хэмжээ"], ["heightRange", "Өндөр"], ["chestCm", "Цээж"]] as const;

/** Хувцасны хэмжээний хүснэгт. Ховор хэрэгтэй тул хураастай, бөглөсөн бол нээлттэй. */
export function SizeChartEditor({ rows, onChange }: { rows: SizeChartRow[]; onChange: (rows: SizeChartRow[]) => void }) {
  return (
    <details open={rows.length > 0 || undefined} className="group min-w-0 rounded-[14px] border border-line bg-bg px-4 lg:px-6">
      <summary className="flex min-h-[72px] cursor-pointer list-none items-center justify-between gap-3 text-[17px] font-bold text-secondary lg:min-h-[86px] [&::-webkit-details-marker]:hidden">
        <span>Хэмжээний хүснэгт (хувцсанд){rows.length > 0 && <span className="tnum font-medium text-ink-2"> {rows.length} мөр</span>}</span>
        <ChevronDown className="size-[22px] shrink-0 transition-transform group-open:rotate-180" aria-hidden />
      </summary>
      <div className="pb-4 lg:pb-[22px]">
        {rows.length > 0 && (
          <div className="flex flex-col gap-2">
            <div aria-hidden className="grid grid-cols-[repeat(3,minmax(0,1fr))_44px] gap-2 text-[15px] text-ink-2">{COLUMNS.map(([key, label]) => <span key={key}>{label}</span>)}</div>
            {rows.map((row, index) => (
              <div key={index} className="grid grid-cols-[repeat(3,minmax(0,1fr))_44px] items-center gap-2">
                {COLUMNS.map(([key, label]) => <Input key={key} value={row[key] ?? ""} aria-label={`${index + 1}-р мөр, ${label.toLowerCase()}`} onChange={(value) => onChange(rows.map((entry, i) => (i === index ? { ...entry, [key]: value } : entry)))} className="h-12! px-2.5!" />)}
                <IconButton label={`${index + 1}-р мөрийг хасах`} onClick={() => onChange(rows.filter((_, i) => i !== index))}><X className="size-5" aria-hidden /></IconButton>
              </div>
            ))}
          </div>
        )}
        <Button size="sm" variant="soft" className={rows.length > 0 ? "mt-3" : ""} onClick={() => onChange([...rows, { size: "", heightRange: "", chestCm: "" }])}><Plus className="size-5" aria-hidden />Мөр нэмэх</Button>
      </div>
    </details>
  );
}
