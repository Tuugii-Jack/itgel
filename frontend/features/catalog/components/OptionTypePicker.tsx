"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { Button, Confirm, ErrorNote, Field, Input, LinkButton, Pressable } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { useKeyed } from "@/lib/useKeyed";
import type { OptionType, ProductOption } from "@/types";
import { replyLost } from "../createOnce";
import { BASE_TYPES, hasType, TYPE_NAME_MAX, typesLeft, withType } from "../optionTypes";

const message = (e: unknown, fallback: string) => (replyLost(e) ? "Хариу ирсэнгүй. Дахин дарна уу: давхар нэмэгдэхгүй." : e instanceof ApiError ? e.message : fallback);

/**
 * «Төрөл нэмэх»: бэлэн жагсаалтаас сонгоно. `manage` (зөвхөн ADMIN) бол «Шинэ төрөл»-ийг жагсаалтад хадгалж, өөрийн нэмснийг хасна;
 * бусад нь «Өөр төрөл»-ийг зөвхөн энэ бараанд бичнэ. Жагсаалт ирээгүй ч үндсэн нэрсээс сонгож болно.
 */
export function OptionTypePicker({ options, fetchTypes, manage, onAdd, onBlank }: {
  options: ProductOption[];
  /** Тогтмол функц: дэлгүүр, лизинг өөр замаас уншина. */
  fetchTypes: () => Promise<OptionType[]>;
  manage: boolean;
  onAdd: (name: string) => void;
  /** Нэргүй төрөл нэмээд, нэрийг нь мөрөнд нь бичнэ. */
  onBlank: () => void;
}) {
  const toast = useToast();
  const { data, error: loadError, reload } = useKeyed("option-types", fetchTypes);
  /** Энэ маягтад нэмсэн, хассан нь. */
  const [added, setAdded] = useState<OptionType[]>([]);
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [name, setName] = useState<string | null>(null);
  const [asking, setAsking] = useState<OptionType | null>(null);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const types = added.reduce(withType, [...(data ?? BASE_TYPES)]).filter((type) => !type.id || !removed.has(type.id)), own = types.filter((type) => type.id);
  const taken = name !== null && hasType(options, name);

  const save = async () => {
    if (!name?.trim() || saving) return;
    setSaving(true);
    setError(null);
    try {
      const type = await adminApi.addOptionType(name.trim());
      setAdded((now) => [...now.filter((row) => row.id !== type.id), type]);
      toast.success(`«${type.name}» жагсаалтад нэмэгдлээ.`);
      if (hasType(options, type.name)) setName(null);
      else onAdd(type.name);
    } catch (e) {
      setError(message(e, "Нэмж чадсангүй."));
    } finally {
      setSaving(false);
    }
  };
  const remove = async (type: OptionType) => {
    setError(null);
    try {
      await adminApi.removeOptionType(type.id!);
    } catch (e) {
      // Өөр админ түрүүлж хассан бол хүссэн нь биелсэн.
      if (!(e instanceof ApiError && e.status === 404)) return setError(message(e, "Хасаж чадсангүй."));
    }
    setRemoved((now) => new Set(now).add(type.id!));
    setAsking(null);
    if (own.length === 1) setEditing(false);
    toast.success(`«${type.name}» жагсаалтаас хасагдлаа.`);
  };

  return (
    <div className="mb-3.5 flex flex-col gap-3 rounded-[12px] bg-surface p-3">
      <div className="flex flex-wrap gap-2">
        {typesLeft(types, options).map((type) => <Button key={type.name} size="sm" variant="outline" className="max-w-full" onClick={() => onAdd(type.name)}><span className="min-w-0 wrap-anywhere">{type.name}</span></Button>)}
        {manage ? <Button size="sm" variant="soft" aria-expanded={name !== null} onClick={() => { setError(null); setName(name === null ? "" : null); }}><Plus className="size-5" aria-hidden />Шинэ төрөл</Button>
          : <Button size="sm" variant="outline" onClick={onBlank}>Өөр төрөл</Button>}
      </div>
      {name !== null && (
        <div className="flex flex-col gap-2.5 rounded-[12px] border border-line bg-bg p-3.5">
          <Field label="Шинэ төрлийн нэр" hint={taken ? "Энэ бараанд ийм төрөл байна: зөвхөн жагсаалтад нэмэгдэнэ." : "Цаашид бүх бараанд бэлэн сонголтоор гарна."}>
            <Input value={name} onChange={(next) => { setError(null); setName(next); }} maxLength={TYPE_NAME_MAX} placeholder="Жишээ нь Урт" autoFocus onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void save(); } }} />
          </Field>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Button size="sm" disabled={!name.trim()} loading={saving} busyText="Хадгалж байна…" onClick={save}>Хадгалаад нэмэх</Button>
            {!taken && name.trim() && !saving && <LinkButton onClick={() => onAdd(name.trim())}>Зөвхөн энэ бараанд</LinkButton>}
          </div>
        </div>
      )}
      {manage && own.length > 0 && !editing && <LinkButton className="self-start" onClick={() => setEditing(true)}>Жагсаалтаас хасах</LinkButton>}
      {manage && editing && (
        <div className="flex flex-col gap-2.5 border-t border-line pt-3">
          <div className="flex items-center justify-between gap-3"><strong className="text-[16px]">Нэмсэн төрлүүд</strong><LinkButton onClick={() => { setEditing(false); setAsking(null); }}>Болсон</LinkButton></div>
          <div className="flex flex-wrap gap-2">{own.map((type) => <span key={type.id} className="inline-flex min-h-11 max-w-full items-center rounded-[10px] bg-surface-2 pl-3.5 text-[16px] font-semibold"><span className="min-w-0 wrap-anywhere">{type.name}</span><Pressable aria-label={`«${type.name}»-ийг жагсаалтаас хасах`} onClick={() => { setError(null); setAsking(type); }} className="grid size-11 shrink-0 place-items-center text-ink-2"><X className="size-5" aria-hidden /></Pressable></span>)}</div>
          {asking && <Confirm key={asking.id} question={`«${asking.name}»-ийг жагсаалтаас хасах уу?`} yes="Жагсаалтаас хасах" busyText="Хасаж байна…" onYes={() => remove(asking)} onNo={() => setAsking(null)}>Энэ төрөлтэй байгаа бараа өөрчлөгдөхгүй.</Confirm>}
        </div>
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
      {loadError && <ErrorNote onRetry={reload}>Нэмсэн төрлүүд ачаалсангүй. Үндсэн төрлөөс сонгож болно.</ErrorNote>}
    </div>
  );
}
