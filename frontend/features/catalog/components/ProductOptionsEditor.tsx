"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Plus } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { Button, Input, LinkButton } from "@/components/ui";
import type { OptionType, ProductOption } from "@/types";
import type { useProductImages } from "../hooks/useProductImages";
import { linkImage, valueImage, withRename, type Renaming } from "../optionImages";
import { ChipEditor } from "./ChipEditor";
import { OptionTypePicker } from "./OptionTypePicker";
import { ValueImagePicker } from "./ValueImagePicker";

/**
 * Барааны сонголт: өнгө, хэмжээ, урт, утга бүрийн зураг. Дэлгүүр, лизинг хоёр хамт хэрэглэнэ. `onTyped(i, text)` — нэмээгүй бичвэр.
 * `renamed` — нэрийг нь зассаны дараа гарах анхааруулга: үнэ, үлдэгдэл хуучин нэрээрээ хадгалагддаг.
 */
export function ProductOptionsEditor({ options, onChange, onTyped, onRenaming, gallery, renamed, fetchTypes, manageTypes = false }: {
  options: ProductOption[];
  onChange: (options: ProductOption[]) => void;
  onTyped?: (index: number, text: string) => void;
  /** Нэрийг нь бичиж байгаа утга: дуусгаагүй байхад хадгалбал `withRename`-ээр оруулна. */
  onRenaming: (renaming: Renaming | null) => void;
  gallery: ReturnType<typeof useProductImages>;
  renamed?: ReactNode;
  /** Төрлийн бэлэн жагсаалт. Тогтмол функц. */
  fetchTypes: () => Promise<OptionType[]>;
  /** Жагсаалтад нэмэх, хасах: зөвхөн ADMIN. */
  manageTypes?: boolean;
}) {
  const [picking, setPicking] = useState<{ index: number; value: string } | null>(null);
  const [changedName, setChangedName] = useState(false);
  // Зураг орж дуусах хооронд өөр утгад зураг холбосон байж болно: сүүлийн байдал дээр нь нэмнэ.
  const latest = useRef(options);
  useEffect(() => { latest.current = options; }, [options]);
  /** Төрөл бүрийн тогтмол түлхүүр: дээд төрлийг хасахад доод төрөлд бичиж байгаа зүйл өөр дээрээ үлдэнэ. */
  const [keys, setKeys] = useState(() => options.map((_, i) => i));
  const latestKeys = useRef(keys);
  useEffect(() => { latestKeys.current = keys; }, [keys]);
  const nextKey = useRef(options.length);
  const typed = useRef(new Map<number, string>());
  const link = (index: number, value: string, url: string | null) => {
    latest.current = latest.current.map((option, i) => (i === index ? linkImage(option, value, url) : option));
    onChange(latest.current);
  };
  const [adding, setAdding] = useState(false);
  /** Нэрийг нь бичиж байгаа төрөл. */
  const [naming, setNaming] = useState<number | null>(null);
  const add = (name: string) => {
    // Шинэ төрөл хадгалагдаж дуустал утга, төрөл өөрчлөгдсөн байж болно: сүүлийн байдал дээр нь нэмнэ.
    const now = latest.current, key = nextKey.current++;
    onChange([...now, { name, values: [] }]);
    setKeys([...latestKeys.current, key]);
    setAdding(false);
    setNaming(name ? null : now.length);
  };
  const patch = (index: number, next: Partial<ProductOption>) => onChange(options.map((option, i) => (i === index ? { ...option, ...next } : option)));
  const remove = (index: number) => {
    const rest = keys.filter((_, i) => i !== index);
    options.forEach((_, i) => { if (i >= index) onTyped?.(i, typed.current.get(rest[i] ?? -1) ?? ""); });
    onRenaming(null);
    setNaming(null);
    setKeys(rest);
    onChange(options.filter((_, i) => i !== index));
  };
  /** Нэрийн засвар талбараас гарснаас хойш дуусдаг: тэр хооронд өөр төрөл хасагдсан байж болно. */
  const rename = (key: number, from: string, to: string) => {
    const index = latestKeys.current.indexOf(key), now = latest.current;
    if (now[index]?.values.includes(from)) onChange(withRename(now, { index, from, to }));
    setChangedName(true);
  };

  return (
    <Section title="Өнгө, хэмжээ" hint="Сонголтгүй бараа бол хоосон үлдээнэ." aside={<Button size="sm" variant="soft" aria-expanded={adding} onClick={() => setAdding(!adding)}><Plus className="size-5" aria-hidden />Төрөл нэмэх</Button>}>
      {adding && (
        <OptionTypePicker options={options} fetchTypes={fetchTypes} manage={manageTypes} onAdd={add} onBlank={() => add("")} />
      )}
      {options.map((option, index) => (
        <div key={keys[index]} className="border-t border-line py-3.5 last:pb-0">
          <div className="flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1">
            {naming === index || !option.name
              ? <Input value={option.name} onChange={(name) => { setNaming(index); patch(index, { name }); }} placeholder="Төрлийн нэр, жишээ нь Урт" aria-label="Төрлийн нэр" autoFocus={naming === index} className="h-11! max-w-[280px] flex-1" onKeyDown={(event) => { if (event.key === "Enter" && option.name.trim()) { event.preventDefault(); setNaming(null); } }} />
              : <strong className="min-w-0 flex-1 text-[17px] wrap-anywhere">{option.name}</strong>}
            <span className="flex items-center gap-1">
              {naming === index ? option.name.trim() && <Button size="sm" variant="ghost" onClick={() => setNaming(null)}>Болсон</Button> : option.name && <LinkButton className="px-1 text-[15px]" aria-label={`${option.name} төрлийн нэр засах`} onClick={() => setNaming(index)}>Нэр засах</LinkButton>}
              <Button size="sm" variant="ghost" aria-label={`${option.name || "Нэргүй"} төрлийг хасах`} onClick={() => remove(index)}>Хасах</Button>
            </span>
          </div>
          <ChipEditor
            values={option.values} onChange={(values) => patch(index, { values })} label={option.name || "Төрөл"} onTyped={onTyped && ((text) => { typed.current.set(keys[index]!, text); onTyped(index, text); })}
            imageOf={(value) => valueImage(option, value, gallery.images)} onImage={(value) => setPicking({ index, value })}
            onRename={(from, to) => rename(keys[index]!, from, to)}
            onRenaming={(edit) => onRenaming(edit && { index, ...edit })}
          />
        </div>
      ))}
      {changedName && renamed && <p role="status" className="mt-3 mb-0 rounded-[10px] bg-warn-bg px-3.5 py-2.5 text-[15px] leading-[1.45] font-medium text-warn">{renamed}</p>}
      {options.length > 0 && <p className="mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">Олон утгыг таслалаар зэрэг бичиж болно: S, M, L. Зүүн талын нүдэнд зургийг нь холбовол дэлгүүрт сонгоход гарна.</p>}
      {picking && options[picking.index]?.values.includes(picking.value) && (
        <ValueImagePicker
          option={options[picking.index]!} value={picking.value} options={options} gallery={gallery}
          onPick={(value, url) => link(picking.index, value, url)} onMove={(value) => setPicking({ ...picking, value })} onClose={() => setPicking(null)}
        />
      )}
    </Section>
  );
}
