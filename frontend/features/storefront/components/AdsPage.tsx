"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Section } from "@/components/admin/Section";
import { PageHead, Panel } from "@/components/admin/shared";
import { ProductImage } from "@/components/ProductImage";
import { Button, Confirm, Empty, ErrorNote, Skeleton } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useToast } from "@/lib/toast";
import type { AdminAd } from "@/types";
import { hasImage, linkLabel } from "../ads";
import { AdForm } from "./AdForm";
import { AdVisible } from "./AdVisible";

export function AdsPage() {
  const toast = useToast();
  const [rows, setRows] = useState<AdminAd[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Шинэ зарын маягтыг хадгалсны дараа хоосолно. */
  const [round, setRound] = useState(0);
  const requests = useRef(0);

  const load = useCallback(async () => {
    const request = ++requests.current;
    setError(null);
    try {
      const data = await adminApi.ads();
      if (request === requests.current) setRows(data);
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, []);
  useEffect(() => deferEffect(() => { void load(); }), [load]);

  /** Серверийн хариугаар мөрийг нь солино. Явж байсан хуучин уншилт үүнийг дарж бичихгүй. */
  const put = (ad: AdminAd) => {
    requests.current++;
    setRows((prev) => (prev?.some((row) => row.id === ad.id) ? prev.map((row) => (row.id === ad.id ? ad : row)) : [...(prev ?? []), ad]));
  };
  const drop = (id: string) => {
    requests.current++;
    setRows((prev) => prev?.filter((row) => row.id !== id) ?? null);
  };

  return (
    <div>
      <PageHead title="Зар" hint="Дэлгүүрийн нүүрний дээд том зураг." back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} />
      <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[minmax(0,1.54fr)_minmax(0,1fr)] lg:gap-5">
        <Section title="Шинэ зар" className="lg:order-last">
          <AdForm key={round} sortOrder={rows?.length ?? 0} known={rows ?? []} onSaved={(ad) => { put(ad); setRound((n) => n + 1); toast.success("Зар нэмэгдлээ."); }} />
        </Section>
        <div className="flex min-w-0 flex-col gap-3.5">
          {error && <ErrorNote onRetry={load}>{error}</ErrorNote>}
          {!rows ? !error && <><Skeleton className="h-[200px] rounded-[14px] lg:h-[298px]" /><Skeleton className="h-[200px] rounded-[14px] lg:h-[298px]" /></>
            : rows.length === 0 ? <Panel><Empty>Зар алга.</Empty></Panel>
            : rows.map((row) => <AdCard key={row.id} ad={row} onChanged={put} onDeleted={() => drop(row.id)} />)}
        </div>
      </div>
    </div>
  );
}

function AdCard({ ad, onChanged, onDeleted }: { ad: AdminAd; onChanged: (ad: AdminAd) => void; onDeleted: () => void }) {
  const toast = useToast();
  const [mode, setMode] = useState<"edit" | "delete" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = ad.title || "Нэргүй зар";
  const remove = async () => {
    setError(null);
    try {
      await adminApi.deleteAd(ad.id);
    } catch (e) {
      // Өөр хүн, эсвэл хариу нь тасарсан өмнөх даралт аль хэдийн устгасан.
      if (!(e instanceof ApiError && e.status === 404)) {
        setMode(null);
        return setError(e instanceof ApiError ? e.message : "Устгаж чадсангүй.");
      }
    }
    toast.success("Зар устлаа.");
    onDeleted();
  };
  if (mode === "edit") {
    return <div data-ad={ad.title}><Section title="Зар засах"><AdForm ad={ad} onCancel={() => setMode(null)} onSaved={(next) => { onChanged(next); setMode(null); toast.success("Зар хадгалагдлаа."); }} /></Section></div>;
  }
  return (
    <article data-ad={ad.title} aria-label={name} className="overflow-hidden rounded-[14px] border border-line bg-bg">
      <ProductImage src={hasImage(ad) ? ad.imageUrl : null} alt="" className={`aspect-[3/1] w-full ${ad.isActive ? "" : "opacity-50"}`} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-3.5 py-3 lg:px-5 lg:py-3.5">
        <div className="min-w-0 flex-1 basis-[180px]">
          <div className="text-[18px] leading-snug font-bold wrap-anywhere">{name}</div>
          <div className="text-[15px] text-ink-2 wrap-anywhere">{hasImage(ad) ? `Дарахад: ${linkLabel(ad.linkUrl)}` : "Зураг ороогүй. «Засах» дарж зураг нэмнэ, эсвэл устгана."}</div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <AdVisible ad={ad} onChanged={onChanged} />
          <Button size="sm" variant="outline" disabled={mode === "delete"} onClick={() => setMode("edit")}>Засах</Button>
          <Button size="sm" variant="danger" disabled={mode === "delete"} onClick={() => { setError(null); setMode("delete"); }}>Устгах</Button>
        </div>
        {mode === "delete" && <Confirm danger question={`«${name}» зарыг устгах уу?`} yes="Тийм, устгах" busyText="Устгаж байна…" onNo={() => setMode(null)} onYes={remove}>{ad.isActive ? "Дэлгүүрийн нүүрнээс шууд алга болно." : "Буцааж сэргээх боломжгүй."}</Confirm>}
        {error && <div className="w-full"><ErrorNote>{error}</ErrorNote></div>}
      </div>
    </article>
  );
}
