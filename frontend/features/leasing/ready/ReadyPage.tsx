"use client";

import { memo, useState } from "react";
import { Plus } from "lucide-react";
import { SearchField } from "@/components/admin/SearchField";
import { PageHead, PRODUCT_STATUS_LABEL, PRODUCT_STATUS_TONE } from "@/components/admin/shared";
import { Stats } from "@/components/admin/Stats";
import { Badge, Button, Empty, ErrorNote, Skeleton, Stale, Tabs } from "@/components/ui";
import { CELL, GoodsCard, GoodsName, GoodsSkeleton, HEAD } from "@/features/catalog/components/GoodsList";
import { useReleases } from "@/features/catalog/hooks/useReleases";
import type { ReleaseRow } from "@/features/catalog/releases";
import { isOwner } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { ApiError, leasingApi } from "@/lib/api";
import { money, num } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useKeepScroll } from "@/lib/useKeepScroll";
import { useKeyed } from "@/lib/useKeyed";
import { useWide } from "@/lib/useWide";
import { atWorkspaceQuery, updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { onSale } from "./readyBody";
import { ReadyForm } from "./ReadyForm";

const SHUT = { edit: null, round: null, new: null };
const shut = () => updateWorkspaceQuery(SHUT, true);
const fetchProducts: Parameters<typeof useReleases>[2] = (query) => leasingApi.products(query);
const fetchStock = () => leasingApi.readyStock();
/** Хуудсын маягт: ангилал, засах бараа, эзэмшигчид. `key` — барааны id, шинэ бол "new", эзэмшигчтэй бол "new:owner". */
const fetchForm = async (key: string) => {
  const [categories, product, owners] = await Promise.all([leasingApi.categories(), key.startsWith("new") ? null : leasingApi.product(key), key === "new:owner" ? leasingApi.productOwners() : null]);
  return { categories, product, owners };
};

/** Лизингийн өөрийн бэлэн бараа. Төлбөр нь лизингийн дансанд ордог тул дэлгүүрийн бараанаас тусдаа. */
export function ReadyPage() {
  const { user } = useAdminSession();
  const owner = isOwner(user?.role);
  const [edit] = useWorkspaceQuery("edit");
  const [roundId] = useWorkspaceQuery("round");
  const [creating] = useWorkspaceQuery("new");
  const visible = !edit && !creating;
  const page = useReleases(true, visible, fetchProducts);
  const stock = useKeyed("stock", fetchStock);
  useKeepScroll(visible);
  const back = (changed: boolean) => {
    if (changed) { page.markChanged(); void stock.reload(); }
    // Хожуу ирсэн хариу энэ хооронд нээсэн өөр барааны маягтыг хаахгүй.
    if (atWorkspaceQuery(edit ? { edit, round: roundId } : { new: creating })) shut();
  };
  return (
    <>
      {!visible && <Opened key={edit || "new"} id={edit || (owner ? "new:owner" : "new")} roundId={roundId} known={new Set(page.list?.products.map((product) => product.id))} onClose={back} />}
      <div hidden={!visible}><List page={page} owner={owner} stock={stock} /></div>
    </>
  );
}

function Opened({ id, roundId, known, onClose }: { id: string; roundId: string; known: ReadonlySet<string>; onClose: (changed: boolean) => void }) {
  const { data, error, reload } = useKeyed(id, fetchForm);
  if (!data) return (
    <>
      <PageHead title={id.startsWith("new") ? "Бэлэн бараа нэмэх" : "Бэлэн бараа засах"} back={{ label: "Бэлэн бараа", onClick: () => onClose(false) }} />
      {error ? <ErrorNote onRetry={reload}>{error}</ErrorNote> : <Skeleton className="h-[420px] rounded-[14px]" />}
    </>
  );
  const { product, categories, owners } = data;
  const round = product ? product.rounds.find((row) => row.id === roundId) ?? product.currentRound ?? product.rounds[0] ?? null : null;
  return <ReadyForm product={product} round={round} categories={categories} owners={owners} known={known} onClose={onClose} onSaved={() => onClose(true)} />;
}

type ReadyTab = "" | "hidden";
const TABS: Record<ReadyTab, { label: string; empty: string }> = {
  "": { label: "Зарагдаж байгаа", empty: "Зарагдаж байгаа бэлэн бараа алга. Нэмэх эсвэл захиалгаас шилжүүлнэ үү." },
  hidden: { label: "Нуусан", empty: "Нуусан бараа алга." },
};

function List({ page, owner, stock }: { page: ReturnType<typeof useReleases>; owner: boolean; stock: ReturnType<typeof useKeyed<Awaited<ReturnType<typeof fetchStock>>>> }) {
  const { q, list, rows, fresh, complete, error, load, loadMore } = page;
  const wide = useWide(true);
  const [raw] = useWorkspaceQuery("tab");
  const tab: ReadyTab = raw === "hidden" ? "hidden" : "";
  const by = { "": rows.filter((row) => onSale(row.round.status)), hidden: rows.filter((row) => !onSale(row.round.status)) };
  const shown = by[tab];
  const reload = () => Promise.all([load(), stock.reload()]);
  const numbers = stock.data;
  return (
    <>
      <PageHead
        title="Бэлэн бараа"
        hint={owner ? "Бүх лизингийн бэлэн бараа. Шинэ бараа нэмэхдээ эзэмшигчийг нь сонгоно." : "Лизингийн өөрийн бараа. Дэлгүүрт бусад бараатай адил харагдана."}
        back={{ label: "Цэс", href: "/workspace/leasing/menu", phone: true }}
        actions={<Button size="sm" className="min-h-12!" onClick={() => updateWorkspaceQuery({ ...SHUT, new: "1" })}><Plus className="size-5" aria-hidden />Бараа нэмэх</Button>}
      />
      <div className="flex flex-col lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <Tabs className="mb-3.5 max-lg:order-2 max-lg:-mx-4 max-lg:px-4 lg:mb-0 lg:px-3" label="Барааны төлөв" value={tab} onChange={(next) => updateWorkspaceQuery({ tab: next || null })} items={(["", "hidden"] as const).map((id) => ({ id, label: TABS[id].label, count: list && complete ? by[id].length : undefined }))} />
        <div className="mb-3.5 max-lg:order-1 lg:mb-0 lg:px-5 lg:py-4">
          <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} maxLength={100} placeholder="Барааны нэр" />
        </div>
        <div className="max-lg:order-3">
          {error && <div className="mb-3.5 lg:mx-5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
          <Stale busy={list !== null && !fresh && !error}>
            {list === null ? !error && <GoodsSkeleton />
              : shown.length === 0 ? <Empty>{q.trim() ? "Хайлтад тохирох бараа алга." : TABS[tab].empty}</Empty>
              : wide ? (
                <table className="w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
                  <thead><tr><th className={HEAD}>Бараа</th><th className={`${HEAD} w-[14%]`}>Үнэ</th><th className={`${HEAD} w-[10%] text-right!`}>Байгаа</th><th className={`${HEAD} w-[12%] text-right!`}>Түр барьсан</th><th className={`${HEAD} w-[12%] text-right!`}>Зарж болох</th><th className={`${HEAD} w-[25%]`}><span className="sr-only">Үйлдэл</span></th></tr></thead>
                  <tbody>{shown.map((row) => <Row key={row.round.id} {...row} wide locked={!fresh} reload={reload} />)}</tbody>
                </table>
              ) : <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2 lg:border-t lg:border-line lg:p-5">{shown.map((row) => <Row key={row.round.id} {...row} wide={false} locked={!fresh} reload={reload} />)}</ul>}
            {list && !complete && <div className="flex flex-wrap items-center justify-center gap-3 p-3.5 text-[15px] text-ink-2 lg:border-t lg:border-line"><span>Эхний {list.products.length} бараа харагдаж байна.</span><Button size="sm" variant="outline" disabled={!fresh} busyText="Ачаалж байна…" onClick={loadMore}>Үлдсэн {list.total - list.products.length} барааг үзэх</Button></div>}
          </Stale>
        </div>
      </div>
      {numbers && <Stats className="mt-3.5 lg:mt-5" label="Нийт үлдэгдэл" items={[{ label: "Нийт байгаа", value: `${num(numbers.onHand)} ш` }, { label: "Захиалгад түр барьсан", value: `${num(numbers.reserved)} ш` }, { label: "Зарж болох", value: `${num(numbers.available)} ш`, tone: numbers.available > 0 ? "ok" : undefined }]} />}
    </>
  );
}

const FROM_ORDER = "Лизингийн захиалгаас шилжүүлсэн";

const Row = memo(function Row({ product, round, wide, locked, reload }: ReleaseRow & { wide: boolean; locked: boolean; reload: () => Promise<unknown> }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const free = round.available ?? Math.max(0, round.stock - (round.reserved ?? 0));
  const move = (status: "ACTIVE" | "HIDDEN") => async () => {
    setError(null);
    try {
      await leasingApi.updateRound(round.id, { status });
      toast.success(status === "HIDDEN" ? "Нуулаа." : "Дэлгүүрт гарлаа.");
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Төлөв солигдсонгүй.");
    }
  };
  const back = round.status === "HIDDEN" || round.status === "DRAFT";
  const label = (action: string) => `${product.name}: ${action}`;
  const actions = (
    <>
      <Button size="sm" variant="outline" disabled={locked} aria-label={label("засах")} onClick={() => updateWorkspaceQuery({ ...SHUT, edit: product.id, round: round.id })}>Засах</Button>
      {back ? <Button size="sm" variant="ghost" disabled={locked} aria-label={label("дэлгүүрт гаргах")} onClick={move("ACTIVE")}>Дэлгүүрт гаргах</Button> : <Button size="sm" variant="ghost" disabled={locked} aria-label={label("нуух")} onClick={move("HIDDEN")}>Нуух</Button>}
    </>
  );
  const badge = round.status !== "ACTIVE" ? <Badge tone={PRODUCT_STATUS_TONE[round.status]} className="text-[14px]!">{PRODUCT_STATUS_LABEL[round.status]}</Badge> : free === 0 && <Badge tone="danger" className="text-[14px]!">{round.stock > 0 ? "Бүгд баригдсан" : "Дууссан"}</Badge>;
  const sub = [product.category?.name, round.note?.startsWith(FROM_ORDER) && "лизингээс шилжсэн"].filter(Boolean).join(", ");
  const head = <GoodsName card={!wide} image={product.images[0]} name={product.name} sub={sub} />;
  const note = error && <ErrorNote>{error}</ErrorNote>;
  if (!wide) return <GoodsCard head={head} badges={badge || undefined} rows={[["Байгаа", `${round.stock} ш`], ["Захиалгад түр барьсан", `${round.reserved ?? 0} ш`], ["Зарж болох", `${free} ш`]]} price={money(round.sellPrice)} actions={actions}>{note || undefined}</GoodsCard>;
  return (
    <>
      <tr className="hover:bg-surface">
        <td className={CELL}>{head}{badge && <div className="mt-1.5 pl-16">{badge}</div>}</td>
        <td className={`${CELL} tnum font-bold whitespace-nowrap`}>{money(round.sellPrice)}</td>
        <td className={`${CELL} tnum text-right`}>{round.stock} ш</td>
        <td className={`${CELL} tnum text-right`}>{round.reserved ?? 0} ш</td>
        <td className={`${CELL} tnum text-right font-bold`}>{free} ш</td>
        <td className={CELL}><div className="flex flex-wrap justify-end gap-1.5">{actions}</div></td>
      </tr>
      {note && <tr><td colSpan={6} className="px-5 pb-4">{note}</td></tr>}
    </>
  );
});
