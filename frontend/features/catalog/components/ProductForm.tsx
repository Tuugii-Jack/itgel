"use client";

import { useRef, useState } from "react";
import { CalendarDays, Check } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { Button, ErrorNote } from "@/components/ui";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import type { AdminCategory, AdminProduct } from "@/types";
import { createProductOnce, REPLY_LOST, replyLost } from "../createOnce";
import { carryCombos, combosWith } from "../comboDraft";
import { useProductImages } from "../hooks/useProductImages";
import { valuesWith, withRename, type Renaming } from "../optionImages";
import { productBody, productProblem, seedProduct, withTyped, type ProductDraft } from "../productDraft";
import { ComboSection } from "./ComboSection";
import { FormHead } from "./FormParts";
import { ProductBasicsCard } from "./ProductBasicsCard";
import { ProductImages } from "./ProductImages";
import { ProductOptionsEditor } from "./ProductOptionsEditor";
import type { ReleaseKind } from "./ReleaseForm";
import { SizeChartEditor } from "./SizeChartEditor";

/** Каталогийн бараа: нэр, зураг, сонголт. Үнэ, огноо, төлөв нь гаргалтаар тусад нь үүснэ. */
export function ProductForm({ product, categories, backLabel = "Бараа", onClose, onSaved }: {
  product: AdminProduct | null;
  categories: AdminCategory[];
  backLabel?: string;
  /** `changed` — зураг нь аль хэдийн хадгалагдсан: жагсаалт хуучирсан. */
  onClose: (changed?: boolean) => void;
  onSaved: (result?: { productId: string; release?: ReleaseKind }) => void | Promise<void>;
}) {
  const toast = useToast();
  const { user } = useAdminSession();
  const [draft, setDraft] = useState<ProductDraft>(() => seedProduct(product, categories[0]?.id ?? ""));
  const [opened] = useState(() => JSON.stringify(draft));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  /** Зураг оруулахад id хэрэгтэй тул шинэ барааг урьдчилж үүсгэдэг. */
  const [createdId, setCreatedId] = useState<string | null>(null);
  const id = useRef(product?.id ?? null);
  const creating = useRef<Promise<string> | null>(null);
  /** Хариу нь ирээгүй анхны үүсгэх хүсэлтийн цаг. */
  const lostAt = useRef<number | null>(null);
  const typed = useRef<Record<number, string>>({});
  const renaming = useRef<Renaming | null>(null);
  /** Сервер дээр хослолын тохиргоо байж болно: бүгдийг арилгасан бол хоосноор нь илгээнэ. */
  const hadCombos = useRef(Boolean(product?.combos?.length));

  const create = async (body: ReturnType<typeof productBody>) => {
    const startedAt = Date.now();
    if (body.combos) hadCombos.current = true;
    try {
      const made = await createProductOnce(body, lostAt.current);
      lostAt.current = null;
      id.current = made.product.id;
      setCreatedId(made.product.id);
      return made;
    } catch (e) {
      if (replyLost(e)) lostAt.current ??= startedAt;
      throw e;
    }
  };
  const ensureId = (): Promise<string> => {
    if (id.current) return Promise.resolve(id.current);
    if (!draft.categoryId) return Promise.reject(new Error("Эхлээд ангиллаа сонгоно уу."));
    return (creating.current ??= create(productBody(draft, [])).then((made) => made.product.id).finally(() => { creating.current = null; }));
  };
  const gallery = useProductImages(product?.images ?? [], ensureId);

  const edit = (next: Partial<ProductDraft>) => { setError(null); setDraft((old) => ({ ...old, ...next })); };
  const setOptions = (options: ProductDraft["options"]) => { setError(null); setDraft((old) => ({ ...old, options, combos: carryCombos(old.combos, old.options, options) })); };
  const dirty = JSON.stringify(draft) !== opened || gallery.pending.length > 0 || (createdId !== null && gallery.images.length > 0);

  const save = async (release?: ReleaseKind) => {
    if (locked.current || gallery.uploading) return;
    const named = withRename(draft.options, renaming.current), options = withTyped(named, Object.assign([], typed.current));
    const full = { ...draft, options, combos: carryCombos(carryCombos(draft.combos, draft.options, named), named, options) };
    const problem = productProblem(full) ?? (gallery.pending.length > 0 ? `${gallery.pending.length} зураг ороогүй байна. Дахин оролдох эсвэл зургийг нь хасаад хадгална уу.` : null);
    if (problem) return setError(problem);
    locked.current = true;
    setSaving(true);
    setError(null);
    try {
      const images = await gallery.settled();
      const body = productBody(full, images, Boolean(product?.description), hadCombos.current);
      if (id.current) await adminApi.updateProduct(id.current, body);
      else {
        const made = await create(body);
        // Өмнөх хариугүй оролдлогоор үүссэн бол одоо бичсэнээр нь шинэчилнэ.
        if (made.found) await adminApi.updateProduct(made.product.id, body);
      }
      gallery.markSaved(images);
      toast.success(product || createdId ? "Бараа хадгалагдлаа." : "Бараа үүслээ.");
      // Амжилттай бол түгжээг тайлахгүй: маягт хаагдах хооронд дахин дарсан нь дахин илгээнэ.
      await onSaved({ productId: id.current!, release });
      return;
    } catch (e) {
      setError(replyLost(e) ? id.current ? "Хариу ирсэнгүй. Бичсэн зүйл хэвээр байна, дахин хадгална уу." : REPLY_LOST : e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    }
    locked.current = false;
    setSaving(false);
  };

  const blocked = saving || gallery.uploading || !draft.name.trim() || !draft.categoryId;
  return (
    <div>
      <FormHead title={product ? "Бараа засах" : "Шинэ бараа"} back={backLabel} dirty={dirty} busy={saving} onClose={() => onClose(createdId !== null || (product !== null && gallery.images !== product.images))} />
      <div className="grid items-start gap-3.5 lg:grid-cols-[minmax(0,1.62fr)_minmax(300px,1fr)] lg:gap-5">
        <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0 lg:gap-5">
          <ProductBasicsCard name={draft.name} onName={(name) => edit({ name })} description={draft.description} onDescription={(description) => edit({ description })} categoryId={draft.categoryId} onCategory={(categoryId) => edit({ categoryId })} categories={categories} descriptionRows={4} />
          <ProductImages gallery={gallery} locked={saving} usedBy={(url) => [...valuesWith(draft.options, url), ...combosWith(draft.options, draft.combos, url)]} />
          <ProductOptionsEditor fetchTypes={adminApi.optionTypes} manageTypes={user?.role === "ADMIN"} options={draft.options} onChange={setOptions} onTyped={(index, text) => { typed.current[index] = text; }} onRenaming={(edit) => { renaming.current = edit; }} gallery={gallery} renamed={(product?.roundCount ?? 0) > 0 && "Нэр солигдлоо. Гаргалт дээрх үнэ, үлдэгдэл хуучин нэрээрээ байгаа: хадгалсны дараа гаргалтаа нээж шалгана уу."} />
          <ComboSection options={draft.options} rows={draft.combos} onChange={(combos) => edit({ combos })} gallery={gallery} />
          <SizeChartEditor rows={draft.sizeChart} onChange={(sizeChart) => edit({ sizeChart })} />
        </fieldset>
        <Section title="Дараа нь" className="lg:sticky lg:top-[95px]">
          {error && <div className="mb-3"><ErrorNote>{error}</ErrorNote></div>}
          <div className="flex flex-col gap-2.5">
            <Button size="bar" full disabled={blocked} busyText="Хадгалж байна…" onClick={() => save()}>Хадгалах</Button>
            <Button full variant="outline" disabled={blocked} busyText="Хадгалж байна…" onClick={() => save("preorder")}><CalendarDays className="size-5 shrink-0" aria-hidden />Хадгалаад захиалга авч эхлэх</Button>
            <Button full variant="outline" disabled={blocked} busyText="Хадгалж байна…" onClick={() => save("ready")}><Check className="size-5 shrink-0" aria-hidden />Хадгалаад бэлэн гаргах</Button>
          </div>
          <p className="mt-3.5 mb-0 text-[15px] leading-[1.45] text-ink-2">{gallery.uploading ? "Зураг орж дуусахыг хүлээж байна…" : !draft.name.trim() ? "Барааны нэрээ бичээд хадгална." : "Хадгалахад дэлгүүрт шууд гарахгүй. Үнэ тавьж гаргасны дараа л хүмүүст харагдана."}</p>
        </Section>
      </div>
    </div>
  );
}
