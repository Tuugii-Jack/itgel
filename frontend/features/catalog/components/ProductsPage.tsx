"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { SearchField } from "@/components/admin/SearchField";
import { PageHead } from "@/components/admin/shared";
import { Badge, Button, Confirm, Empty, ErrorNote, Select, Skeleton, Stale } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useOnKeyChange } from "@/lib/syncKey";
import { useToast } from "@/lib/toast";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminProduct } from "@/types";
import { useAdminProducts } from "../hooks/useAdminProducts";
import { optionCounts } from "../roundDraft";
import { CELL, GoodsCard, GoodsName, GoodsSkeleton, HEAD } from "./GoodsList";
import { ProductForm } from "./ProductForm";
import { ReleaseForm } from "./ReleaseForm";

/** Сервер нэг удаад 200 барааг устгана. */
const DELETE_MAX = 200;
const CLOSED = { edit: null, release: null, kind: null };
const openEdit = (id: string) => updateWorkspaceQuery({ ...CLOSED, edit: id });
const openRelease = (id: string) => updateWorkspaceQuery({ ...CLOSED, release: id });

/** Бараа = каталогийн загвар (нэр, зураг, сонголт). Үнэ, огноо нь гаргалт дээр. */
export function ProductsPage() {
  const [edit] = useWorkspaceQuery("edit");
  const [release] = useWorkspaceQuery("release");
  const [kind] = useWorkspaceQuery("kind");
  const visible = !edit && !release;
  const page = useAdminProducts(visible);
  const { forget } = page;
  const scroll = useRef(0);
  useEffect(() => {
    // Хөтөч бүр `scrollTo`-оос юм буцааж болзошгүй: cleanup болгож өгөхгүй.
    window.scrollTo(0, visible ? scroll.current : 0);
    if (!visible) return;
    const remember = () => { scroll.current = window.scrollY; };
    window.addEventListener("scroll", remember, { passive: true });
    return () => window.removeEventListener("scroll", remember);
  }, [visible]);
  const back = () => updateWorkspaceQuery(CLOSED);

  return (
    <>
      {release ? <ReleaseForm key={release} kind={kind === "ready" ? "ready" : "preorder"} initialProductId={release} backLabel="Бараа" onClose={back} onSaved={() => { forget(); back(); }} />
        : edit && <Editor key={edit} id={edit} page={page} onClose={(changed) => { if (changed) forget(); back(); }} onSaved={(result) => {
            forget();
            updateWorkspaceQuery({ ...CLOSED, ...(result?.release && { release: result.productId, kind: result.release === "ready" ? "ready" : null }) }, true);
          }} />}
      <div hidden={!visible}><Catalog {...page} /></div>
    </>
  );
}

type Page = ReturnType<typeof useAdminProducts>;

/** Жагсаалтад байгаа барааг дахин татахгүй. Холбоосоор шууд нээсэн бол нэг барааг татна. */
function Editor({ id, page, onClose, onSaved }: { id: string; page: Page; onClose: (changed?: boolean) => void; onSaved: Parameters<typeof ProductForm>[0]["onSaved"] }) {
  const { categories, categoryError, loadCategories } = page;
  const [product, setProduct] = useState<AdminProduct | null>(() => page.list?.rows.find((row) => row.id === id) ?? null);
  const [error, setError] = useState<string | null>(null);
  const known = id === "new" || product !== null;
  const load = useCallback(async () => {
    setError(null);
    try {
      setProduct(await adminApi.product(id));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Бараа ачаалж чадсангүй.");
    }
  }, [id]);
  useEffect(() => (known ? undefined : deferEffect(() => { void load(); })), [known, load]);
  if (known && categories) return <ProductForm product={product} categories={categories} onClose={onClose} onSaved={onSaved} />;
  const problem = error ?? categoryError;
  return (
    <>
      <PageHead title={id === "new" ? "Шинэ бараа" : "Бараа засах"} back={{ label: "Бараа", onClick: () => onClose() }} />
      {problem ? <ErrorNote onRetry={error ? load : loadCategories}>{problem}</ErrorNote> : <Skeleton className="h-[340px] rounded-[14px]" />}
    </>
  );
}

function Catalog({ list, fresh, error, load, loadMore, filters: { q, category }, categories, categoryError, loadCategories }: Page) {
  const toast = useToast();
  const wide = useWide(true);
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set());
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  // Шүүлт солигдмогц сонголт хүчингүй: харагдахгүй барааг устгахгүй.
  useOnKeyChange(JSON.stringify([q, category]), () => { setIds(new Set()); setAsking(false); setDeleteError(null); });
  const select = useCallback((next: (ids: ReadonlySet<string>) => ReadonlySet<string>) => {
    setAsking(false);
    setDeleteError(null);
    setIds(next);
  }, []);
  const toggle = useCallback((id: string) => select((old) => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  }), [select]);
  const clear = () => select(() => new Set());
  const locked = !fresh || deleting;
  const rows = list?.rows ?? [];
  const filtered = Boolean(q || category);

  const remove = async () => {
    setDeleting(true);
    setDeleteError(null);
    try {
      const { deleted } = await adminApi.bulkDelete([...ids]);
      toast.success(deleted > 0 ? `${deleted} бараа устлаа.` : "Сонгосон бараа аль хэдийн устсан байна.");
      clear();
      await load();
    } catch (e) {
      setDeleteError(e instanceof ApiError ? e.message : "Устгаж чадсангүй.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <PageHead title="Бараа" hint="Нэр, зураг, сонголт. Үнэ, огноог «Гаргах» дээр тавина." back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} actions={<Button size="sm" className="min-h-12!" onClick={() => openEdit("new")}><Plus className="size-5" aria-hidden />Бараа нэмэх</Button>} />
      <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <div className="mb-3.5 flex flex-wrap gap-2.5 lg:mb-0 lg:px-5 lg:py-4">
          <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Барааны нэр" className="flex-1 basis-[260px]" />
          <label className="w-full lg:w-[230px]"><span className="sr-only">Ангилал</span><Select value={category} onChange={(value) => updateWorkspaceQuery({ category: value || null })}><option value="">Бүх ангилал</option>{categories?.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}</Select></label>
          {filtered && <div className="flex w-full flex-wrap items-center justify-between gap-2 text-[15px] text-ink-2"><span className="tnum">{fresh ? `${list!.total} бараа олдсон` : "Хайж байна…"}</span><Button size="sm" variant="ghost" onClick={() => updateWorkspaceQuery({ q: null, category: null })}>Шүүлт цэвэрлэх</Button></div>}
        </div>
        {categoryError && <div className="mb-3.5 lg:mx-5"><ErrorNote onRetry={loadCategories}>Ангилал: {categoryError}</ErrorNote></div>}
        {error && <div className="mb-3.5 lg:mx-5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
        {ids.size > 0 && (
          <div className="sticky top-2 z-10 mb-3.5 lg:top-[77px] lg:mb-0 lg:border-t lg:border-line lg:bg-bg lg:px-5 lg:py-3">
            {asking ? <Confirm question={`${ids.size} бараа устгах уу?`} yes="Тийм, устгах" danger busyText="Устгаж байна…" onNo={() => setAsking(false)} onYes={remove}>{names(rows, ids)}. Гаргалт нь хамт хаагдаж, дэлгүүрээс алга болно. Захиалгын түүх үлдэнэ.</Confirm>
              : <div className="flex flex-wrap items-center gap-2 max-lg:rounded-[14px] max-lg:border max-lg:border-line max-lg:bg-bg max-lg:p-3"><span className="tnum min-w-0 flex-1 basis-40 text-[16px] font-semibold">{ids.size} бараа сонгосон{ids.size > DELETE_MAX && <span className="block text-[15px] font-normal text-danger">Нэг удаад {DELETE_MAX} хүртэл барааг устгана.</span>}</span><Button size="sm" variant="ghost" onClick={clear}>Болих</Button><Button size="sm" variant="danger" disabled={locked || ids.size > DELETE_MAX} onClick={() => setAsking(true)}>Устгах</Button></div>}
            {deleteError && <div className="mt-3"><ErrorNote>{deleteError}</ErrorNote></div>}
          </div>
        )}
        <Stale busy={list !== null && !fresh && !error}>
          {list === null ? !error && <GoodsSkeleton />
            : rows.length === 0 ? <Empty>{filtered ? "Шүүлтэд тохирох бараа алга." : "Бараа алга. «Бараа нэмэх»-ээр эхлүүлнэ."}</Empty>
            : wide ? (
              <table className="w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
                <thead><tr>
                  <th className={`${HEAD} w-[52px]`}><input type="checkbox" aria-label="Бүгдийг сонгох" disabled={locked} checked={ids.size > 0 && ids.size === rows.length} onChange={(event) => { const all = event.target.checked; select(() => new Set(all ? rows.map((row) => row.id) : [])); }} className="block size-5 cursor-pointer accent-secondary" /></th>
                  <th className={HEAD}>Бараа</th><th className={`${HEAD} w-[17%]`}>Гаргалт</th><th className={`${HEAD} w-[16%]`}>Сонголт</th><th className={`${HEAD} w-[10%]`}>Зураг</th><th className={`${HEAD} w-[202px]`}><span className="sr-only">Үйлдэл</span></th>
                </tr></thead>
                <tbody>{rows.map((row) => <Row key={row.id} row={row} wide checked={ids.has(row.id)} locked={locked} onToggle={toggle} />)}</tbody>
              </table>
            ) : <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2 lg:border-t lg:border-line lg:p-5">{rows.map((row) => <Row key={row.id} row={row} wide={false} checked={ids.has(row.id)} locked={locked} onToggle={toggle} />)}</ul>}
          {list && list.page < list.pages && <div className="flex justify-center p-3.5 lg:border-t lg:border-line"><Button size="sm" variant="outline" disabled={locked} busyText="Ачаалж байна…" onClick={loadMore}>Цааш үзэх, {list.total - rows.length} бараа</Button></div>}
        </Stale>
      </div>
    </div>
  );
}

/** «Ус буцалгагч, Модон ор болон 3 бараа». */
const names = (rows: AdminProduct[], ids: ReadonlySet<string>) => {
  const all = rows.filter((row) => ids.has(row.id)).map((row) => row.name);
  return `${all.slice(0, 4).join(", ")}${all.length > 4 ? ` болон ${all.length - 4} бараа` : ""}`;
};

const Row = memo(function Row({ row, wide, checked, locked, onToggle }: { row: AdminProduct; wide: boolean; checked: boolean; locked: boolean; onToggle: (id: string) => void }) {
  const box = <input type="checkbox" aria-label={`${row.name} сонгох`} checked={checked} disabled={locked} onChange={() => onToggle(row.id)} className="block size-5 cursor-pointer accent-secondary" />;
  const released = <Badge tone={row.roundCount > 0 ? "brand" : "neutral"} className="text-[14px]!">{row.roundCount > 0 ? `${row.roundCount} удаа гаргасан` : "Гаргаагүй"}</Badge>;
  const images = row.images.length > 0 ? `${row.images.length} зураг` : <span className="text-warn">Зураггүй</span>;
  const actions = <><Button size="sm" variant="outline" disabled={locked} aria-label={`${row.name} засах`} onClick={() => openEdit(row.id)}>Засах</Button><Button size="sm" variant="soft" disabled={locked} aria-label={`${row.name} гаргах`} onClick={() => openRelease(row.id)}>Гаргах</Button></>;
  const name = <GoodsName card={!wide} image={row.images[0]} name={row.name} sub={row.category?.name ?? "Ангилалгүй"} disabled={locked} onOpen={() => openEdit(row.id)} />;
  if (!wide) return <GoodsCard selected={checked} head={name} badges={released} rows={[["Сонголт", optionCounts(row.options)], ["Зураг", images]]} price={<label className="flex min-h-11 cursor-pointer items-center gap-2.5 pr-2 text-[15px] font-medium text-ink-2">{box}Сонгох</label>} actions={actions} />;
  return (
    <tr className={checked ? "bg-primary-soft" : "hover:bg-surface"}>
      <td className={CELL}>{box}</td><td className={CELL}>{name}</td><td className={CELL}>{released}</td><td className={`${CELL} tnum wrap-anywhere`}>{optionCounts(row.options)}</td><td className={`${CELL} tnum`}>{images}</td>
      <td className={CELL}><div className="flex justify-end gap-1.5">{actions}</div></td>
    </tr>
  );
});
