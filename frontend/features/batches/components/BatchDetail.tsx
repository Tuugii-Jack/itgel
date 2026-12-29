"use client";

import { useState } from "react";
import { BATCH_STAGE_LABEL, PageHead, Panel } from "@/components/admin/shared";
import { AskButton, Badge, Button, ErrorNote, Notice, ProgressStrip, Skeleton, Stale, Tabs } from "@/components/ui";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { isFullAdmin } from "@/lib/admin-role";
import { adminApi } from "@/lib/api";
import { dayLabel, rangeLabel } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useAdminSession } from "@/lib/admin-session";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { BatchShipment } from "@/types";
import { useBatchDetail } from "../hooks/useBatchDetail";
import { progressLine, STAGES, unpaidQty } from "../stage";
import { BatchHistory } from "./BatchHistory";
import { BatchOrders } from "./BatchOrders";
import { BatchProducts } from "./BatchProducts";
import { Cargo } from "./Cargo";
import { EditBatch } from "./BatchForms";
import { Receive } from "./Receive";
import { Shipments } from "./Shipments";

const TABS = ["receive", "cargo", "products", "orders", "history"] as const;
type TabId = (typeof TABS)[number];

/** Нэг багц: ирэлт, карго, бараа, захиалга, түүх. Таб нь URL-д; ирэлт, каргод бичсэн тоо таб солиход арилахгүй. */
export function BatchDetail({ batchId, onBack, onListChanged }: { batchId: string; onBack: () => void; onListChanged: () => void }) {
  const toast = useToast();
  const { user } = useAdminSession();
  const [tabRaw, setTab] = useWorkspaceQuery("tab", "receive");
  const [orderId, setOrderId] = useWorkspaceQuery("order");
  const tab: TabId = (TABS as readonly string[]).includes(tabRaw) ? (tabRaw as TabId) : "receive";
  const { batch, setBatch, hasOrders, loading, error, load, run, failureOf } = useBatchDetail(batchId, { withOrders: tab === "orders", visible: !orderId, onListChanged });
  const orderChanged = useDeferredReload(load, !orderId);
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  const [cargoUnsaved, setCargoUnsaved] = useState(false);
  const [cargoFirst, setCargoFirst] = useState(false);
  const back = { label: "Ачааны багц", onClick: onBack };
  const order = orderId && <OrderDetail orderId={orderId} workspace="shop" backLabel="Ачааны багц руу" onClose={() => setOrderId(null)} onChanged={() => { orderChanged(); onListChanged(); }} />;

  if (!batch) return order || (error ? <><PageHead title="Ачааны багц" back={back} /><ErrorNote onRetry={() => load(tab === "orders")}>{error}</ErrorNote></>
    : <div aria-hidden><Skeleton className="mb-3 h-6 w-32" /><Skeleton className="mb-5 h-9 w-64" /><Skeleton className="mb-4 h-[230px] rounded-[14px] lg:mb-5" /><Skeleton className="h-[420px] rounded-[14px]" /></div>);

  const line = progressLine(batch);
  const unlinked = batch.unlinkedQty ?? 0;
  const unpaid = unpaidQty(batch), added = batch.products.reduce((sum, product) => sum + (product.addedQty ?? 0), 0);
  const numbers = [["Захиалсан", batch.orderedQty ?? 0, "text-ink"], ...(unlinked > 0 ? [["Багцад холбосон", batch.linkedQty ?? 0, "text-ink"]] : []), ["Ирсэн", batch.arrivedQty ?? 0, "text-ok"], ["Дутуу", batch.remainingQty ?? 0, (batch.remainingQty ?? 0) > 0 ? "text-warn" : "text-ok"]] as [string, number, string][];
  const facts = [batch.cargoRef && `Карго ${batch.cargoRef}`, `${dayLabel(batch.createdAt)}-нд үүссэн`, batch.etaFrom && batch.etaTo && `${rangeLabel(batch.etaFrom, batch.etaTo)}-нд ирэх`, batch.deadline && `${dayLabel(batch.deadline)}-нд захиалга хаагдах`, batch.weightKg != null && `${batch.weightKg} кг`].filter(Boolean).join(", ");
  const move = (next: boolean) => async () => {
    // Агуулахад орсны дараа карго өөрчлөгдөхгүй: бичээд хадгалаагүй үнэ чимээгүй алга болох ёсгүй.
    setCargoFirst(next && cargoUnsaved);
    if (next && cargoUnsaved) return setTab("cargo");
    const target = BATCH_STAGE_LABEL[(next ? batch.nextStage : batch.previousStage)!];
    if (await run("stage", () => (next ? adminApi.advanceBatch(batch.id, batch.stage) : adminApi.revertBatchStage(batch.id, batch.stage)))) toast.success(`Багц «${target}» шатанд орлоо.`);
  };
  const undoShipment = async (shipment: BatchShipment) => {
    let removed = false;
    if (!(await run(`ship:${shipment.id}`, async () => { removed = (await adminApi.undoShipment(shipment.id)).batchRemoved; }))) return;
    toast.success(`Буцаалаа. ${shipment.left} бараа «Замд гараагүй» болсон.${removed ? " Хоосорсон ачаа арилсан." : ""}`);
    if (removed) onBack();
  };
  const addProducts = () => { setTab("products"); setPicking(true); };

  return (
    <>
      {order}
      <div hidden={Boolean(orderId)}>
        <PageHead title={batch.name} hint={facts} back={back} actions={<Button size="sm" variant="outline" aria-expanded={editing} onClick={() => setEditing(!editing)}>Мэдээлэл засах</Button>} />
        {editing && <Panel title="Багцын мэдээлэл" className="mb-4 lg:mb-5"><EditBatch batch={batch} onClose={() => setEditing(false)} onSaved={(updated) => { setBatch((current) => current && { ...current, ...updated }); setEditing(false); onListChanged(); toast.success("Багцын мэдээлэл хадгалагдлаа."); }} /></Panel>}
        {error && <div className="mb-4"><ErrorNote onRetry={() => load()}>{error}</ErrorNote></div>}

        <Panel className="mb-4 lg:mb-5">
          <div className="px-4 pt-4 pb-4 lg:px-6 lg:pt-5"><ProgressStrip label="Багцын явц" steps={STAGES.map((stage) => BATCH_STAGE_LABEL[stage])} current={STAGES.indexOf(batch.stage)} /></div>
          <div className="flex flex-wrap items-end gap-x-12 gap-y-3 border-t border-line px-4 py-3.5 lg:px-6 lg:py-4">
            {numbers.map(([label, value, color]) => <div key={label}><div className="text-[15px] text-ink-2">{label}</div><div className={`tnum text-[21px] leading-tight font-extrabold tracking-[-0.02em] lg:text-[26px] ${color}`}>{value} ш</div></div>)}
            {(batch.progress === "mismatch" || batch.progress === "complete") && <Badge tone={line.tone} className="mb-1">{line.text}</Badge>}
            <div className="flex flex-wrap items-center gap-2 max-lg:w-full lg:ml-auto lg:has-[[role=alertdialog]]:w-full">
              {batch.nextStage && <AskButton size="sm" variant="soft" question={`Багцыг «${BATCH_STAGE_LABEL[batch.nextStage]}» шат руу шилжүүлэх үү?`} yes="Тийм, шилжүүлэх" busyText="Шилжүүлж байна…" detail={batch.nextStage === "AT_WAREHOUSE" ? "Дотор нь байгаа захиалгууд дагаж шилжинэ. Дараа нь бараа нэмэх, хасах, карго үнэ өөрчлөх боломжгүй." : "Багцын ажил дууссанд тооцогдоно."} onYes={move(true)}>{`«${BATCH_STAGE_LABEL[batch.nextStage]}» болгох`}</AskButton>}
              {batch.previousStage && <AskButton size="sm" variant="ghost" question={`Багцыг «${BATCH_STAGE_LABEL[batch.previousStage]}» шат руу буцаах уу?`} yes="Тийм, буцаах" busyText="Буцааж байна…" detail="Дотор нь байгаа захиалгууд дагаж буцна." onYes={move(false)}>Шат буцаах</AskButton>}
              {failureOf("stage") && <div className="w-full"><ErrorNote>{failureOf("stage")}</ErrorNote></div>}
              {cargoFirst && cargoUnsaved && <div className="w-full"><ErrorNote>Карго үнийг бичсэн ч хадгалаагүй байна. Эхлээд «Карго хадгалах» дарна уу.</ErrorNote></div>}
            </div>
          </div>
          <Tabs className="border-t border-line px-4 py-3 md:px-4 md:py-0 md:border-b-0!" label="Ачааны ажлууд" value={tab} onChange={setTab} items={[{ id: "receive", label: "Хүлээн авах" }, { id: "cargo", label: "Карго" }, { id: "products", label: "Бараа", count: batch.products.length }, { id: "orders", label: "Захиалга", count: hasOrders ? batch.orders.length : undefined }, { id: "history", label: "Түүх" }]} />
        </Panel>

        <Shipments shipments={batch.shipments ?? []} canUndo={isFullAdmin(user?.role)} failureOf={failureOf} onUndo={undoShipment} />

        {unlinked > 0 && <div className="mb-4 lg:mb-5"><Notice tone="warn" title={`${unlinked} ш захиалсан бараа энэ багцад холбогдоогүй`}>Ирсэн, дутууг бүрэн гэж тооцохгүй. Ирэлт бүртгэхийн өмнө «Бараа» хэсгээс тухайн барааг нэмнэ.</Notice></div>}

        {added > 0 && <div className="mb-4 lg:mb-5"><Notice tone="warn" title={`Ачаа гарсны дараа ${added} ш нэмэгдсэн`}>Захиалсан тоонд орсон ч гарсан ачаанд байхгүй байж магадгүй. Аль бараа болохыг «Бараа» хэсэгт харна.</Notice></div>}

        {unpaid > 0 && <div className="mb-4 lg:mb-5"><Notice tone="warn" title={`${unpaid} ш захиалга багцад ороогүй, төлбөр нь дутуу`}>{batch.stage === "IN_TRANSIT" ? "Барааны үнэ бүрэн төлөгдмөгц, эсвэл ADMIN «Захиалсан»-д оруулмагц багцад өөрөө орно. «Агуулахад» шатанд шилжүүлснээс хойш нэмэгдэхгүй." : "Багц «Зам дээр» байхад захиалсан бараа л багцад ордог."}</Notice></div>}

        <Stale busy={loading}>
          <div hidden={tab !== "receive"}>{batch.products.length === 0 ? <Panel className="p-5"><p className="mt-0 mb-3 text-[16px]">Эхлээд багцад бараагаа холбоно.</p><Button onClick={addProducts}>Бараа нэмэх</Button></Panel> : <Receive batch={batch} onSaved={() => { onListChanged(); return load(); }} />}</div>
          <div hidden={tab !== "cargo"}>{batch.products.length === 0 ? <Panel className="p-5 text-[16px] text-ink-2">Бараа нэмсний дараа карго үнээ бичнэ.</Panel> : <Cargo batch={batch} onUnsaved={setCargoUnsaved} onSaved={() => { onListChanged(); return load(); }} />}</div>
          {tab === "products" && <BatchProducts batch={batch} picking={picking} setPicking={setPicking} failureOf={failureOf} onRemove={(roundId) => run(`remove:${roundId}`, () => adminApi.removeBatchProduct(batch.id, roundId))} onAdded={(count) => { toast.success(`${count} бараа багцад нэмэгдлээ.`); onListChanged(); return load(); }} />}
          {tab === "orders" && (hasOrders
            ? <BatchOrders batch={batch} failureOf={failureOf} onOpen={setOrderId} onSmsSent={() => load()}
                onOmit={(id) => run(`order:${id}`, () => adminApi.omitBatchOrder(batch.id, id))} onReinstate={(id) => run(`order:${id}`, () => adminApi.reinstateBatchOrder(batch.id, id))} />
            : !error && <div aria-hidden className="flex flex-col gap-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[120px] rounded-[14px] lg:h-[56px]" />)}</div>)}
          {tab === "history" && <BatchHistory batch={batch} />}
        </Stale>
      </div>
    </>
  );
}
