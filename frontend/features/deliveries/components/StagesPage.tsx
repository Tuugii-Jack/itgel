"use client";

import { useState } from "react";
import { Clock, Printer, SlidersHorizontal, Truck } from "lucide-react";
import { SearchField } from "@/components/admin/SearchField";
import { PageHead, Panel } from "@/components/admin/shared";
import { Button, Confirm, Empty, ErrorNote, LinkButton, Notice, Skeleton, Stale, Tabs, Toggle } from "@/components/ui";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { recentLabel } from "@/lib/format";
import { areaOf } from "@/lib/locations";
import { orderReplyLost } from "@/lib/orderAttempt";
import { groupDeliveriesByDistrict, printDeliveries } from "@/lib/printing/printDeliveries";
import { createReadGuard } from "@/lib/readGuard";
import { useToast } from "@/lib/toast";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { DeliveryStage, StageDelivery } from "@/types";
import { inParts, useStages } from "../hooks/useStages";
import { asPrintable, findDeliveries, givable, giveBody, leftOutText, reprintTitle, stillOut, tripGroups, unpaid } from "../stages";
import { courierKey, groupByCourier, NO_COURIER } from "../utils";
import { StageList } from "./StageList";

const STAGES: { id: DeliveryStage; label: string }[] = [{ id: "prepare", label: "Бэлдэх" }, { id: "out", label: "Жолоочид өгсөн" }, { id: "done", label: "Хүргэсэн" }];
/** Утсанд доод цэсний дээр зогсоно. */
const BAR = "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-10 mt-3.5 rounded-[14px] border border-line bg-bg p-3 lg:bottom-3";
const NOTHING: Record<DeliveryStage, string> = { prepare: "Бэлдэх хүргэлт алга.", out: "Жолоочид байгаа хүргэлт алга.", done: "Хүргэсэн хүргэлт алга. Өмнөх өдрүүдийнхийг Түүхээс харна." };
/** Хоёр үйлдэл хоёулаа давхар дарахад нэг л удаа бичигдэнэ. */
const messageOf = (e: unknown) => (orderReplyLost(e) ? "Хариу ирсэнгүй, хадгалагдсан байж магадгүй. Дахин дарж болно: давхар бичигдэхгүй." : e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");

/** Хүргэлт: өдрөөр хуваахгүй, гурван шат. Хүргэгдэх хүртлээ алга болохгүй, удсан нь дээрээ. */
export function StagesPage() {
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const toast = useToast();
  const page = useStages();
  const { stage, list, fresh, loading, error, board } = page;
  const [courier] = useWorkspaceQuery("courier");
  const [district] = useWorkspaceQuery("district");
  const [q] = useWorkspaceQuery("q", "", true);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  /** Хэвлээд хариу хүлээж байна. «Тийм» дарах хүртэл юу ч шилжихгүй; хуудас хаагдвал асуулт арилж, бүгд Бэлдэх дотор үлдэнэ. */
  const [asking, setAsking] = useState<{ rows: StageDelivery[]; key: string } | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  /** Сонгосон олныг «Хүргэсэн» болгох асуулт. */
  const [delivering, setDelivering] = useState(false);
  const [deliverError, setDeliverError] = useState<string | null>(null);
  const [savingBusy, setSavingBusy] = useState(false);
  /** Утсанд дүүрэг, хайлт «Шүүх» дотор. Компьютерт үргэлж харагдана. */
  const [filtering, setFiltering] = useState(false);
  /** Асуулт дарсан товчны байранд гарч болно: давхар товшилт уншаагүй асуултыг батлахгүй. */
  const [guard] = useState(() => createReadGuard(700));

  const rows = list?.stage === stage ? list.rows : [];
  const found = findDeliveries(rows, q), people = groupByCourier(asPrintable(found), board?.couriers.filter((row) => row.isActive));
  const own = courier ? found.filter((row) => courierKey(row) === courier) : found;
  const places = groupDeliveriesByDistrict(asPrintable(own));
  const visible = district ? own.filter((row) => row.district === district) : own;
  const chosen = visible.filter((row) => picked.has(row.id)), target = chosen.length > 0 ? chosen : visible;
  const owing = visible.filter(unpaid), payable = owing.length > 0 ? visible.filter((row) => !unpaid(row)) : visible;
  const ready = givable(target), leftOut = leftOutText(target), missing = rows.filter((row) => !row.courierName);
  /** «Шүүх» дотор юу асаалттай байгааг хаалттай үед нь ч хэлнэ. */
  const active = [district, q].filter(Boolean).length;
  const count = (value: number) => (fresh ? value : undefined);

  const move = (next: DeliveryStage) => { setPicked(new Set()); setAsking(null); setDelivering(false); page.setProblems([]); updateWorkspaceQuery({ stage: next === "prepare" ? null : next, courier: null, district: null }); };
  const toggle = (ids: string[], on: boolean) => setPicked((before) => { const next = new Set(before); for (const id of ids) if (on) next.add(id); else next.delete(id); return next; });
  const report = (done: number, failed: number, text: string) => { if (done > 0) toast.success(failed > 0 ? `${done} ${text}, ${failed} нь болсонгүй.` : `${done} ${text}.`); };

  const print = () => { guard.arm(); setAskError(null); page.setProblems([]); setAsking({ rows: ready, key: crypto.randomUUID() }); printDeliveries(asPrintable(ready), { heading: "Хүргэлт" }); };
  const give = async () => {
    if (!asking || !guard.ready()) return;
    setAskError(null);
    try {
      const result = await inParts(giveBody(asking.rows), (part) => adminApi.giveDeliveries(part, asking.key));
      setAsking(null);
      setPicked(new Set());
      report(result.done.length, result.failed.length, "хүргэлтийг жолоочид өгсөн");
      await page.apply(result);
    } catch (e) {
      setAskError(messageOf(e));
    }
  };
  /** «Үгүй»: юу ч шилжихгүй. Хариу нь тасарсны дараа бол аль хэдийн шилжсэн байж болох тул жагсаалтаа шинэчилнэ. */
  const keep = () => { setAsking(null); if (askError) void page.load(); };
  const deliver = async (ids: string[], single: boolean): Promise<string | null> => {
    try {
      const result = await inParts(ids, adminApi.markDelivered);
      toggle(result.done, false);
      report(result.done.length, result.failed.length, "хүргэлт хүргэсэн боллоо");
      await page.apply(result, single);
      return null;
    } catch (e) {
      void page.load();
      return messageOf(e);
    }
  };
  const deliverOne = async (id: string) => { page.fail(id, null); const problem = await deliver([id], true); if (problem) page.fail(id, problem); };
  const deliverChosen = async () => { if (!guard.ready()) return; setDeliverError(null); const problem = await deliver(chosen.map((row) => row.id), false); setDeliverError(problem); if (!problem) setDelivering(false); };
  const switchBusy = async (on: boolean) => {
    setSavingBusy(true);
    try { await page.setBusy(on); } catch (e) { toast.error(messageOf(e)); } finally { setSavingBusy(false); }
  };
  /** Төлөв, цаг хөдлөхгүй. Яг одоо жолоочид байгааг нь асууж байж хэвлэнэ. */
  const reprint = async (wanted: StageDelivery[]) => {
    try {
      const { rows: current } = await adminApi.deliveryStage("out"), left = stillOut(wanted, current), gone = wanted.length - left.length;
      if (gone > 0) { toast.error(`${gone} хүргэлт орсонгүй: хүргэгдсэн эсвэл буцаж ирсэн байна.`); await page.load(); }
      if (left.length > 0) printDeliveries(asPrintable(left), { heading: "Хүргэлт", reprint: reprintTitle(new Date()) });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Хэвлэж чадсангүй.");
    }
  };

  const listProps = { now: page.now, canWrite, locked: !fresh || asking !== null, picked, board, failures: page.failures, onPick: toggle, onCourier: page.saveCourier, onDeliver: deliverOne, onReturn: page.bringBack };
  return (
    <div>
      <PageHead
        title="Хүргэлт"
        hint={<span className="max-lg:hidden">Хамгийн удсан нь дээрээ.</span>}
        actions={<>
          <Button size="sm" variant="outline" onClick={() => updateWorkspaceQuery({ tab: "history", stage: null, courier: null, district: null, q: null })}><Clock className="size-[18px] max-sm:hidden" aria-hidden />Түүх</Button>
          <Button size="sm" variant="outline" onClick={() => updateWorkspaceQuery({ tab: "couriers" })}><Truck className="size-[18px] max-sm:hidden" aria-hidden />Хүргэгчид</Button>
        </>}
      />
      {(canWrite || list?.busy) && (
        <Panel className={`mb-2.5 px-4 py-0 lg:mb-5 lg:px-6 lg:py-2.5 ${list?.busy ? "border-warn-bd bg-warn-bg" : ""}`}>
          {canWrite ? <Toggle label="Ачаалалтай" hint={<span className="max-lg:hidden">{list?.busy ? "Дэлгүүрт «72 цагаас удаж болно» гэсэн анхааруулга гарч байна." : "Асаавал дэлгүүрт анхааруулга гарна."}</span>} checked={Boolean(list?.busy)} disabled={!list || savingBusy} onChange={switchBusy} /> : <span className="block py-2.5 text-[16px] font-semibold text-warn lg:py-0">Ачаалалтай<span className="max-lg:hidden">: дэлгүүрт анхааруулга гарч байна.</span></span>}
        </Panel>
      )}
      <Tabs label="Шат" fit className="mb-2.5 lg:mb-5" value={stage} onChange={move} items={STAGES.map(({ id, label }) => ({ id, label, count: id === "done" ? undefined : list?.counts[id] }))} />
      {page.boardError && canWrite && <div className="mb-3.5"><ErrorNote onRetry={page.loadBoard}>Хүргэгчдийг ачаалж чадсангүй. {page.boardError}</ErrorNote></div>}
      {stage === "prepare" && fresh && missing.length > 0 && (
        <><p className="tnum mt-0 mb-2.5 flex min-h-11 items-center justify-between gap-3 rounded-[14px] border border-warn-bd bg-warn-bg px-4 text-[15px] font-semibold text-warn lg:hidden">{missing.length} нь хүргэгчгүй{canWrite && <LinkButton onClick={() => updateWorkspaceQuery({ tab: "couriers" })}>Дүүрэг оноох</LinkButton>}</p>
        <div className="mb-5 max-lg:hidden"><Notice tone="warn" title={`${missing.length} хүргэлт хүргэгчгүй байна`} action={canWrite && <Button size="sm" variant="outline" onClick={() => updateWorkspaceQuery({ tab: "couriers" })}>Дүүрэг оноох</Button>}>{[...new Set(missing.map((row) => areaOf(row.district)))].join(", ")}</Notice></div></>
      )}
      <div className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
        {(rows.length > 0 || courier || district || q) && (
          <div className="flex flex-col gap-2.5 pb-2.5 lg:p-5">
            <div className="flex gap-2">
            <Button size="sm" variant={active > 0 ? "soft" : "outline"} className="shrink-0 lg:hidden" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}><SlidersHorizontal className="size-[18px]" aria-hidden />Шүүх{active > 0 ? ` ${active}` : ""}</Button>
            <Tabs label="Хүргэгч" chips className="min-w-0 flex-1 max-lg:-mr-4 max-lg:pr-4 lg:flex-wrap" value={courier} onChange={(next) => { setPicked(new Set()); updateWorkspaceQuery({ courier: next || null, district: null }); }} items={[{ id: "", label: "Бүгд", count: count(found.length) }, ...people.filter((group) => group.rows.length > 0 || group.key === courier).map((group) => ({ id: group.key, label: group.name, count: count(group.rows.length) })), ...(courier && !people.some((group) => group.key === courier) ? [{ id: courier, label: courier === NO_COURIER ? "Хуваарилаагүй" : "Хүргэгч", count: count(0) }] : [])]} />
            </div>
            <div className={`flex-col gap-2.5 lg:flex ${filtering ? "flex" : "hidden"}`}>
            {(places.length > 1 || district) && <Tabs label="Дүүрэг" className="max-lg:-mx-4 max-lg:px-4" value={district} onChange={(next) => { setPicked(new Set()); updateWorkspaceQuery({ district: next || null }); }} items={[{ id: "", label: "Бүх дүүрэг", count: count(own.length) }, ...places.map((place) => ({ id: place.district, label: place.title, count: count(place.rows.length) })), ...(district && !places.some((place) => place.district === district) ? [{ id: district, label: district, count: count(0) }] : [])]} />}
            <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} placeholder="Код, нэр, утас, хаяг, бараа" />
            </div>
          </div>
        )}
        {error && <div className="mb-3 lg:m-4"><ErrorNote onRetry={() => page.load()}>{error}</ErrorNote></div>}
        {page.problems.length > 0 && (
          <div className="mb-3.5 lg:mx-5"><Notice tone="danger" title={`${page.problems.length} хүргэлт болсонгүй`} action={<LinkButton onClick={() => page.setProblems([])}>Хаах</LinkButton>}><ul className="tnum m-0 list-none p-0">{page.problems.map((row) => <li key={row.id}>{[row.code, row.message].filter(Boolean).join(": ")}</li>)}</ul></Notice></div>
        )}
        {asking && (
          <div className="mb-3.5 lg:mx-5">
            <Confirm question={`${asking.rows.length} хүргэлтийг жолоочид өгсөн үү?`} yes="Тийм, өгсөн" busyText="Шилжүүлж байна…" onNo={keep} onYes={give}>
              Хуудас хэвлэгдсэнийг шалгаарай. «Үгүй» гэвэл бүгд Бэлдэх дотор үлдэнэ, дахин хэвлэж болно.
              {askError && <div className="mt-3"><ErrorNote>{askError}</ErrorNote></div>}
            </Confirm>
          </div>
        )}
        <Stale busy={list !== null && !fresh && !error}>
          {list?.stage !== stage ? !error && <div aria-hidden className="flex flex-col gap-3 lg:p-5">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-[190px] rounded-[14px] lg:h-[88px]" />)}</div>
            : visible.length === 0 ? <Empty>{rows.length > 0 ? "Шүүлтэд тохирох хүргэлт алга." : NOTHING[stage]}</Empty>
            : stage !== "out" ? <>
                {payable.length > 0 && <StageList rows={payable} {...listProps} />}
                {owing.length > 0 && (
                  <section aria-label="Төлбөр хүлээж байна" className={payable.length > 0 ? "mt-6 lg:mt-0 lg:border-t lg:border-line" : ""}>
                    <h2 className="tnum m-0 pb-2.5 text-[17px] leading-tight font-bold text-secondary lg:bg-surface lg:px-5 lg:py-3.5">Төлбөр хүлээж байна, {owing.length} <span className="block text-[15px] font-normal text-ink-2 sm:inline">Бүрэн төлсний дараа бэлдэнэ, хугацаа тэр цагаас эхэлнэ.</span></h2>
                    <StageList rows={owing} {...listProps} />
                  </section>
                )}
              </>
            : tripGroups(visible).map((group) => (
              <section key={group.key} aria-label={`${group.name}, ${recentLabel(group.givenAt)}`} className="mb-5 last:mb-0 lg:mb-0 lg:border-t lg:border-line">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-2.5 lg:bg-surface lg:px-5">
                  <h2 className="tnum m-0 text-[17px] leading-tight font-bold text-secondary">{group.name} <span className="block text-[15px] font-normal text-ink-2 sm:inline">{recentLabel(group.givenAt)} өгсөн, {group.rows.length} хүргэлт</span></h2>
                  <span className="flex items-center gap-3">
                    {canWrite && <LinkButton onClick={() => toggle(group.rows.map((row) => row.id), !group.rows.every((row) => picked.has(row.id)))}>{group.rows.every((row) => picked.has(row.id)) ? "Сонголтыг арилгах" : "Бүгдийг сонгох"}</LinkButton>}
                    <Button size="sm" variant="outline" aria-label={`${group.name}: дахин хэвлэх`} disabled={!fresh} onClick={() => reprint(group.rows)}><Printer className="size-[18px]" aria-hidden />Дахин хэвлэх</Button>
                  </span>
                </div>
                <StageList rows={group.rows} {...listProps} />
              </section>
            ))}
        </Stale>
        {stage === "done" && list?.stage === "done" && list.page < list.pages && <div className="py-3.5 lg:px-5"><Button full variant="outline" loading={loading} onClick={() => page.load(list.page + 1)}>Цааш үзэх</Button></div>}
      </div>
      {stage === "prepare" && visible.length > 0 && !asking && (
        <div data-bottom-bar className={BAR}>
          {canWrite ? <Button full size="lg" disabled={!fresh || ready.length === 0} onClick={print}><Printer className="size-5" aria-hidden />Хэвлээд жолоочид өгөх ({ready.length})</Button>
            : <Button full variant="outline" disabled={!fresh || ready.length === 0} onClick={() => printDeliveries(asPrintable(ready), { heading: "Хүргэлт" })}><Printer className="size-5" aria-hidden />Хэвлэх ({ready.length})</Button>}
          {canWrite && <p className="tnum mt-2 mb-0 text-center text-[15px] text-ink-2">{chosen.length > 0 ? `Сонгосон ${chosen.length}` : "Бүгд"}{leftOut && `, ${leftOut}`}</p>}
        </div>
      )}
      {stage === "out" && chosen.length > 0 && (
        <div data-bottom-bar className={BAR}>
          {delivering ? (
            <Confirm question={`${chosen.length} хүргэлтийг хүргэсэн үү?`} yes="Тийм, хүргэсэн" busyText="Тэмдэглэж байна…" onNo={() => setDelivering(false)} onYes={deliverChosen}>
              Захиалгыг хүлээлгэн өгсөн болгоно. Буцаах боломжгүй.
              {deliverError && <div className="mt-3"><ErrorNote>{deliverError}</ErrorNote></div>}
            </Confirm>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="tnum text-[16px] font-semibold max-lg:w-full lg:mr-auto">{chosen.length} сонгосон</span>
              <Button variant="outline" size="sm" className="max-lg:flex-1" disabled={!fresh} onClick={() => reprint(chosen)}><Printer className="size-[18px]" aria-hidden />Дахин хэвлэх</Button>
              <Button size="sm" className="max-lg:flex-1" disabled={!fresh} onClick={() => { guard.arm(); setDeliverError(null); setDelivering(true); }}>Хүргэсэн ({chosen.length})</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
