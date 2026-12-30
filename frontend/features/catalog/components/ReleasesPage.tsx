"use client";

import { memo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { RoundBuyers } from "@/components/admin/RoundBuyers";
import { SearchField } from "@/components/admin/SearchField";
import { TimeText } from "@/components/TimeText";
import { PageHead, PRODUCT_STATUS_LABEL, PRODUCT_STATUS_TONE } from "@/components/admin/shared";
import { Badge, Button, Confirm, Empty, ErrorNote, LinkPending, Skeleton, Stale, Tabs } from "@/components/ui";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { adminApi, ApiError } from "@/lib/api";
import { dayTimeLabel } from "@/lib/format";
import { priceLabel } from "@/lib/options";
import { useToast } from "@/lib/toast";
import { useClosing } from "@/lib/useClosing";
import { hasStarted, startTime } from "@/lib/starting";
import { useKeepScroll } from "@/lib/useKeepScroll";
import { useWide } from "@/lib/useWide";
import { atWorkspaceQuery, updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { AdminRound, ProductStatus } from "@/types";
import { useReleases } from "../hooks/useReleases";
import { useStartPick } from "../hooks/useStartPick";
import { canArchive, closesIn, closesSoon, tabOf, waits, type ReleaseRow, type ReleaseTab } from "../releases";
import { optionCounts } from "../roundDraft";
import { CELL, GoodsCard, GoodsName, GoodsSkeleton, HEAD } from "./GoodsList";
import { ReleaseForm } from "./ReleaseForm";
import { RoundForm } from "./RoundForm";
import { StartBar } from "./StartBar";

type Kind = "order" | "ready";
const COPY: Record<Kind, { title: string; hint: string; add: string; tabs: Record<ReleaseTab, string>; empty: Record<ReleaseTab, string> }> = {
  order: {
    title: "Урьдчилсан захиалга", hint: "Хугацаа дуусахад захиалга өөрөө хаагдана.", add: "Шинээр гаргах",
    tabs: { open: "Ажиллаж байгаа", closed: "Хаагдсан", archived: "Архив" },
    empty: { open: "Ажиллаж байгаа урьдчилсан захиалга алга.", closed: "Хаагдсан гаргалт алга.", archived: "Архивласан гаргалт алга." },
  },
  ready: {
    title: "Бэлэн бараа", hint: "Агуулахад байгаа, шууд авах боломжтой бараа.", add: "Бэлэн бараа гаргах",
    tabs: { open: "Зарагдаж байгаа", closed: "Дууссан", archived: "Архив" },
    empty: { open: "Зарагдаж байгаа бэлэн бараа алга.", closed: "Дууссан гаргалт алга.", archived: "Архивласан гаргалт алга." },
  },
};
/** Үүнээс цөөн үлдвэл анхаарна. */
const FEW_LEFT = 3;
const SHUT = { edit: null, new: null, round: null, order: null };
const open = (view: Partial<Record<keyof typeof SHUT, string>>) => updateWorkspaceQuery({ ...SHUT, ...view });
const shut = () => updateWorkspaceQuery(SHUT);

/** Гаргалтын жагсаалт: урьдчилсан эсвэл бэлэн. Засах, худалдан авагч, архивлах нь эндээс. */
export function ReleasesPage({ kind }: { kind: Kind }) {
  const copy = COPY[kind], ready = kind === "ready";
  const router = useRouter();
  const [edit] = useWorkspaceQuery("edit");
  const [creating] = useWorkspaceQuery("new");
  const [buyers] = useWorkspaceQuery("round");
  const [order, setOrder] = useWorkspaceQuery("order");
  // Засах маягт нь жагсаалтаас гаргалтаа авдаг: холбоосоор шууд нээсэн ч жагсаалт татагдана.
  const covered = Boolean(order || buyers || creating);
  const page = useReleases(ready, !covered);
  const editing = edit ? page.rows.find((row) => row.round.id === edit) : undefined;
  const visible = !covered && !edit;
  useKeepScroll(visible);

  return (
    <>
      {order ? <OrderDetail orderId={order} workspace="shop" backLabel={buyers ? "Худалдан авагчид" : copy.title} onClose={() => setOrder(null)} onChanged={page.markChanged} />
        : buyers ? <RoundBuyers roundId={buyers} backLabel={copy.title} onClose={shut} onOpenOrder={setOrder} />
        : creating ? (
          <ReleaseForm kind={ready ? "ready" : "preorder"} backLabel={copy.title} onClose={shut} onSaved={(made) => {
            // Маягт дотроо төрлөө сольсон бол гаргалт нь нөгөө хуудсанд гарна.
            if ((made === "ready") !== ready) return router.push(`/workspace/shop/${made === "ready" ? "ready" : "preorders"}`);
            page.markChanged();
            updateWorkspaceQuery({ ...SHUT, tab: null }, true);
          }} />
        ) : edit && (
          editing ? <RoundForm key={edit} product={editing.product} round={editing.round} backLabel={copy.title} onClose={shut} onSaved={async () => { if (atWorkspaceQuery({ edit })) updateWorkspaceQuery(SHUT, true); await page.load(); }} />
            : <>
                <PageHead title="Гаргалт засах" back={{ label: copy.title, onClick: shut }} />
                {page.error ? <ErrorNote onRetry={page.load}>{page.error}</ErrorNote> : page.fresh && page.complete ? <Empty>Энэ гаргалт олдсонгүй. Устсан байж магадгүй.</Empty> : page.fresh ? <Button variant="outline" onClick={page.loadMore}>Бусад бараанаас хайх</Button> : <Skeleton className="h-[340px] rounded-[14px]" />}
              </>
        )}
      <div hidden={!visible}><Releases kind={kind} {...page} /></div>
    </>
  );
}

function Releases({ kind, q, list, rows, now, fresh, complete, error, load, loadMore }: ReturnType<typeof useReleases> & { kind: Kind }) {
  const copy = COPY[kind], ready = kind === "ready";
  const wide = useWide(true);
  const [tabRaw] = useWorkspaceQuery("tab");
  const tab: ReleaseTab = tabRaw === "closed" || tabRaw === "archived" ? tabRaw : "open";
  const at = new Date(now);
  const byTab: Record<ReleaseTab, ReleaseRow[]> = { open: [], closed: [], archived: [] };
  for (const row of rows) byTab[tabOf(row.round, at)].push(row);
  const shown = byTab[tab];
  const table = [ready ? "Үлдэгдэл" : "Хаагдах", "Үнэ", "Захиалсан"];
  const picks = useStartPick(ready || tab !== "open" ? null : shown), { pickable, chosen, start } = picks;
  const canPick = new Set(pickable.map((row) => row.round.id)), picked = new Set(chosen.map((row) => row.round.id));

  return (
    <div>
      <PageHead title={copy.title} hint={copy.hint} back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} actions={<Button size="sm" className="min-h-12!" onClick={() => open({ new: "1" })}><Plus className="size-5" aria-hidden />{copy.add}</Button>} />
      <div className="flex flex-col lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        <Tabs className="mb-3.5 max-lg:order-2 max-lg:-mx-4 max-lg:px-4 lg:mb-0 lg:px-3" label="Гаргалтын төлөв" value={tab} onChange={(next) => updateWorkspaceQuery({ tab: next === "open" ? null : next })} items={(["open", "closed", "archived"] as const).map((id) => ({ id, label: copy.tabs[id], count: list && complete ? byTab[id].length : undefined }))} />
        <div className="mb-3.5 max-lg:order-1 lg:mb-0 lg:px-5 lg:py-4">
          <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Барааны нэр" />
        </div>
        <div className={`max-lg:order-3 ${chosen.length > 0 ? "max-lg:pb-32" : ""}`}>
          {pickable.length > 0 && (
            <label className="tnum mb-3 flex min-h-11 w-fit cursor-pointer items-center gap-3 text-[16px] font-semibold lg:mx-5 lg:mb-2"><input type="checkbox" checked={chosen.length === pickable.length} disabled={!fresh} onChange={(event) => picks.all(event.target.checked)} className="size-6 accent-secondary" />Бүгдийг сонгох</label>
          )}
          {chosen.length > 0 && <StartBar key={start.key} rows={chosen} mode={start.mode} onMode={picks.setMode} now={at} locked={!fresh} onDone={load} onDrop={picks.drop} />}
          {error && <div className="mb-3.5 lg:mx-5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
          <Stale busy={list !== null && !fresh && !error}>
            {list === null ? !error && <GoodsSkeleton />
              : shown.length === 0 ? <Empty>{q.trim() ? "Хайлтад тохирох гаргалт алга." : copy.empty[tab]}</Empty>
              : wide ? (
                <table className="w-full table-fixed border-separate border-spacing-0 text-[16px] leading-[1.4]">
                  <thead><tr>{pickable.length > 0 && <th className={`${HEAD} w-[52px]`}><span className="sr-only">Сонгох</span></th>}<th className={HEAD}>Бараа</th><th className={`${HEAD} ${ready ? "w-[14%]" : "w-[17%] min-[1400px]:w-[18%]"}`}>{table[0]}</th><th className={`${HEAD} w-[13.5%] min-[1400px]:w-[11%]`}>{table[1]}</th><th className={`${HEAD} w-[13.5%] min-[1400px]:w-[11%]`}>{table[2]}</th><th className={`${HEAD} ${ready ? "w-[32%] min-[1400px]:w-[37%]" : "w-[24%] min-[1400px]:w-[31%]"}`}><span className="sr-only">Үйлдэл</span></th></tr></thead>
                  <tbody>{shown.map((row) => <Row key={row.round.id} {...row} tab={tab} ready={ready} wide columns={pickable.length > 0} pick={canPick.has(row.round.id) ? picks.toggle : undefined} picked={picked.has(row.round.id)} retime={picks.retime} waiting={waits(row.round, at)} locked={!fresh} archivable={canArchive(row.round, ready, at)} reload={load} />)}</tbody>
                </table>
              ) : <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2 lg:border-t lg:border-line lg:p-5">{shown.map((row) => <Row key={row.round.id} {...row} tab={tab} ready={ready} wide={false} pick={canPick.has(row.round.id) ? picks.toggle : undefined} picked={picked.has(row.round.id)} retime={picks.retime} waiting={waits(row.round, at)} locked={!fresh} archivable={canArchive(row.round, ready, at)} reload={load} />)}</ul>}
            {list && !complete && <div className="flex flex-wrap items-center justify-center gap-3 p-3.5 text-[15px] text-ink-2 lg:border-t lg:border-line"><span>Эхний {list.products.length} барааны гаргалт харагдаж байна.</span><Button size="sm" variant="outline" disabled={!fresh} busyText="Ачаалж байна…" onClick={loadMore}>Үлдсэн {list.total - list.products.length} барааг үзэх</Button></div>}
          </Stale>
        </div>
      </div>
    </div>
  );
}

const TAG = "text-[14px]!";

/** Хугацааны шошго. Секунд тутам биш, бичиг нь өөрчлөгдөхөд л дахин зурагдана. */
function Closes({ closeAt }: { closeAt: string }) {
  const text = useClosing(closeAt, closesIn, ""), soon = useClosing(closeAt, closesSoon, false);
  return <Badge tone={soon ? "danger" : "brand"} className={TAG}>{text}</Badge>;
}

const startsIn = (startAt: string): string => (hasStarted(startAt, Date.now()) ? "Эхэллээ" : `${startTime(startAt, Date.now())} өөрөө эхэлнэ`);
/** Эхлэх цаг нь тавигдсан гаргалт. Дэлгүүрт харагдаж байгаа эсэхийг нь хамт хэлнэ. */
function Starts({ startAt, shown }: { startAt: string; shown: boolean }) {
  return <><Badge tone="ok" className={TAG}><TimeText text={useClosing(startAt, startsIn, "")} /></Badge><span className="text-[15px] text-ink-2">{shown ? "Дэлгүүрт харагдаж байна" : "Эхлэх хүртэл нуугдана"}</span></>;
}

const StatusTag = ({ status }: { status: ProductStatus }) => <Badge tone={PRODUCT_STATUS_TONE[status]} className={TAG}>{PRODUCT_STATUS_LABEL[status]}</Badge>;

function State({ round, ready, tab, waiting }: { round: AdminRound; ready: boolean; tab: ReleaseTab; waiting: boolean }) {
  if (waiting && tab === "open" && round.status === "ACTIVE") return <Starts startAt={round.startAt!} shown={round.showBeforeStart ?? false} />;
  if (tab === "archived") return <StatusTag status="ARCHIVED" />;
  const hidden = (round.status === "DRAFT" || round.status === "HIDDEN") && <StatusTag status={round.status} />;
  if (ready) return <>{round.stock <= 0 || round.status === "SOLD_OUT" ? <Badge tone="danger" className={TAG}>Дууссан</Badge> : round.status === "CLOSED" ? <StatusTag status="CLOSED" /> : <Badge tone={round.stock <= FEW_LEFT ? "warn" : "ok"} className={TAG}>{round.stock} ш үлдсэн</Badge>}{hidden}</>;
  return <>{tab === "closed" ? <StatusTag status={round.status === "SOLD_OUT" ? "SOLD_OUT" : "CLOSED"} /> : round.closeAt && <Closes closeAt={round.closeAt} />}{hidden}</>;
}

const Row = memo(function Row({ product, round, tab, ready, wide, columns, pick, picked, retime, waiting, locked, archivable, reload }: ReleaseRow & { columns?: boolean; pick?: (id: string) => void; picked: boolean; retime: (id: string) => void; waiting: boolean; tab: ReleaseTab; ready: boolean; wide: boolean; locked: boolean; archivable: boolean; reload: () => Promise<void> }) {
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const archive = async () => {
    setError(null);
    try {
      await adminApi.updateRound(round.id, { status: "ARCHIVED" });
      toast.success("Архивлагдлаа.");
      setAsking(false);
      await reload();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Архивлаж чадсангүй.");
    }
  };
  const no = `${round.roundNo}-р гаргалт`;
  const batch = round.batch && <Link href={`/workspace/shop/batches?batch=${encodeURIComponent(round.batch.id)}`} prefetch={false} className="press relative inline-block text-secondary underline underline-offset-3 wrap-anywhere">{round.batch.name}<LinkPending /></Link>;
  const head = <GoodsName card={!wide} image={product.images[0]} name={product.name} sub={ready ? `${no}, ${optionCounts(product.options).toLowerCase()}` : batch ? <>{no}, {batch}</> : no} />;
  const ordered = round.orderedQty > 0 ? `${round.customerCount} хүн, ${round.orderedQty} ш` : "Захиалгагүй";
  const price = priceLabel(round.price, round.priceMax);
  const when = !ready && round.closeAt && dayTimeLabel(round.closeAt);
  const held = ready && (round.reserved ?? 0) > 0 && `${round.reserved} ш нөөцөлсөн`;
  const label = (action: string) => `${product.name}, ${no}: ${action}`;
  const box = pick && <input type="checkbox" aria-label={label("сонгох")} checked={picked} disabled={locked} onChange={() => pick(round.id)} className="block size-5 cursor-pointer accent-secondary" />;
  const actions = (
    <>
      {waiting && pick && round.status === "ACTIVE" && <Button size="sm" variant="soft" disabled={locked} aria-label={label("эхлэх цагийг солих")} onClick={() => retime(round.id)}>Цагаа солих</Button>}
      <Button size="sm" variant="outline" disabled={locked} aria-label={label("захиалгууд")} onClick={() => open({ round: round.id })}>Захиалгууд</Button>
      <Button size="sm" variant="outline" disabled={locked} aria-label={label(ready ? "үлдэгдэл засах" : "засах")} onClick={() => open({ edit: round.id })}>{ready ? "Үлдэгдэл засах" : "Засах"}</Button>
    </>
  );
  const archiver = archivable && <Button size="sm" variant="ghost" disabled={locked} aria-label={label("архивлах")} aria-expanded={asking} onClick={() => { setError(null); setAsking(!asking); }}>Архивлах</Button>;
  const question = asking && (
    <>
      <Confirm question={`«${product.name}», ${no}. Архивлах уу?`} yes="Тийм, архивлах" busyText="Архивлаж байна…" onNo={() => setAsking(false)} onYes={archive}>Дэлгүүрээс харагдахгүй болно. Захиалгууд нь хэвээр үлдэнэ.</Confirm>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </>
  );
  const state = <State round={round} ready={ready} tab={tab} waiting={waiting} />;
  if (!wide) return <GoodsCard selected={Boolean(box) && picked} head={box ? <label className="grid cursor-pointer grid-cols-[minmax(0,1fr)_44px] items-center gap-2">{head}<span className="grid size-11 place-items-center">{box}</span></label> : head} badges={state} rows={[...(when ? [["Хаагдах", when] as [string, string]] : []), ["Захиалсан", ordered], ...(held ? [["Төлбөр хүлээж буй", `${round.reserved} ш`] as [string, string]] : [])]} price={price} extra={archiver || undefined} actions={actions}>{question || undefined}</GoodsCard>;
  return (
    <>
      <tr className={box && picked ? "bg-primary-soft" : "hover:bg-surface"}>
        {columns && <td className={CELL}>{box}</td>}
        <td className={CELL}>{head}</td>
        <td className={CELL}><div className="flex flex-wrap items-center gap-1.5">{state}</div>{(when || held) && <div className="tnum mt-1 text-[15px] text-ink-2">{when || held}</div>}</td>
        <td className={`${CELL} tnum font-bold whitespace-nowrap`}>{price}</td>
        <td className={`${CELL} tnum`}>{ordered}</td>
        <td className={CELL}><div className="flex flex-wrap justify-end gap-1.5">{actions}{archiver}</div></td>
      </tr>
      {question && <tr><td colSpan={columns ? 6 : 5} className="px-5 pb-4">{question}</td></tr>}
    </>
  );
});
