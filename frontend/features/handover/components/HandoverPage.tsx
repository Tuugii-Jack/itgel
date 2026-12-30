"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { QrCode } from "lucide-react";
import { SearchField } from "@/components/admin/SearchField";
import { CallButton, PageHead, Panel } from "@/components/admin/shared";
import { Button, buttonClass, Empty, ErrorNote, LinkPending, Notice, Skeleton, Stale, Tabs } from "@/components/ui";
import { cargoHref } from "@/features/cargo/lib/cargo";
import { useAdminSession } from "@/lib/admin-session";
import { handoverSearchKind } from "@/lib/adminWorkflow";
import { api } from "@/lib/api";
import { customerNameLabel } from "@/lib/format";
import type { HandoverReceiptStore } from "@/lib/printing/handoverReceipt";
import { useOnKeyChange } from "@/lib/syncKey";
import { useToast } from "@/lib/toast";
import { atWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { openTarget, orderCodeOf, useHandover } from "../hooks/useHandover";
import { seesCashbox } from "../counter";
import type { ReceiptSource } from "../target";
import { printReceipt } from "../utils";
import { CashboxPanel } from "./CashboxPanel";
import { HandoverDetail, HandoverDetailSkeleton, TargetFacts } from "./HandoverDetail";
import { HistoryPanel } from "./HistoryPanel";
import { PendingList, PeopleList } from "./PendingList";

const QrScanner = dynamic(() => import("@/components/QrScanner").then((module) => module.QrScanner), { ssr: false, loading: () => <Skeleton className="mx-auto aspect-square w-full max-w-[220px]" /> });

/** Баримт дээрх дэлгүүрийн мэдээлэл. Хэвлэж болох дэлгэц нээгдэхэд л татна: цонх нээх нь даралттайгаа зэрэг байх ёстой. */
function useReceiptStore(needed: boolean) {
  const [store, setStore] = useState<HandoverReceiptStore | undefined>();
  const asked = useRef(false);
  useEffect(() => {
    if (!needed || asked.current) return;
    asked.current = true;
    api.store().then((value) => setStore({ name: value.storeName, phone: value.phone, address: value.address }), () => { asked.current = false; });
  }, [needed]);
  return store;
}

/** Ажилтан нөгөө гартаа хайрцаг барьж байгаа: товч доод талд, том. */
export function HandoverPage() {
  const toast = useToast();
  const [tab, setTab] = useWorkspaceQuery("tab");
  /** «Ачаа»-гийн SMS жагсаалтаас нээсэн: олгосны дараа тийшээ буцна. Дараагийн хүн нээхэд ч хэвээр. */
  const [from] = useWorkspaceQuery("from");
  const cargo = from === "cargo" ? { label: "SMS жагсаалт", href: cargoHref("sms") } : null;
  const { user } = useAdminSession();
  const history = tab === "done", cash = tab === "cash";
  const page = useHandover(!history && !cash);
  const { target, people, wide, wanted, looking, lookError, pending } = page;
  const [text, setText] = useState(page.q);
  const [scanning, setScanning] = useState(false);
  const [given, setGiven] = useState<string | null>(null);
  const store = useReceiptStore(history || target !== null);
  // QR, холбоосоос ирсэн дотоод кодыг хайлтын талбарт бичихгүй.
  useOnKeyChange(wanted, () => { setText(page.q); setScanning(false); });

  const print = (source: ReceiptSource, rows: { id: string; qty: number }[]) => {
    const qty = new Map(rows.map((row) => [row.id, row.qty]));
    try {
      printReceipt(source, source.items.filter((item) => !item.cancelled && qty.has(item.id)).map((item) => ({ ...item, qty: qty.get(item.id)! })), target?.code ? target.shopDue : 0, store);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Хэвлэж чадсангүй.");
    }
  };
  const open = (values: Parameters<typeof openTarget>[0]) => {
    setGiven(null);
    openTarget(values);
  };
  const search = () => {
    const value = text.trim();
    if (value.length < 2) return;
    // Яг ижил хайлт: URL өөрчлөгдөхгүй тул шууд дахин асууна.
    if (value === (page.q || page.code)) return page.look();
    open(handoverSearchKind(value) === "code" ? { code: orderCodeOf(value) } : { q: value });
  };

  const detail = target ? (
    <HandoverDetail
      key={target.key}
      target={target}
      checking={looking}
      checkError={lookError}
      onCheck={page.look}
      onPrint={(rows) => print(target.receipt, rows)}
      onGiven={(pieces, paid) => {
        setGiven(paid ? `${paid} авч, ${pieces} ширхэг өгсөн.` : `${pieces} ширхэг өгсөн.`);
        // Хариу иртэл дараагийн хүнээ нээсэн байж болно: түүнийг хаахгүй.
        if (atWorkspaceQuery({ scan: page.scan, code: page.code, q: page.q, customer: page.customerId, person: page.person })) openTarget({}, true);
        return page.reloadPending();
      }}
    />
  ) : null;
  // Утсанд хүний бараа бүтэн дэлгэцээр. Кодоор нээж байхад ч жагсаалт анивчихгүй.
  if (!wide && !history && !cash && (target || ((page.code || page.scan || page.person) && looking))) {
    return (
      <>
        <PageHead title={target ? customerNameLabel(target.name) : "Уншиж байна"} hint={target && <TargetFacts target={target} />} back={cargo ?? { label: "Хүлээлгэн өгөх", onClick: () => openTarget({}) }} actions={target && <CallButton name={target.name} phone={target.phone} className="size-[52px]" />} />
        {detail ?? <HandoverDetailSkeleton />}
      </>
    );
  }

  return (
    <div>
      <PageHead title="Хүлээлгэн өгөх" back={cargo ?? { label: "Өнөөдрийн ажил", href: "/workspace/shop/today", phone: true }} />
      <Tabs className="mb-3.5 lg:mb-5 lg:rounded-[14px] lg:border lg:bg-bg lg:px-3" label="Олголтын хэсэг" items={[{ id: "", label: "Олгох", count: pending?.total }, { id: "done", label: "Өгсөн түүх" }, ...(seesCashbox(user?.role) || cash ? [{ id: "cash", label: "Өнөөдрийн касс" }] : [])]} value={history ? "done" : cash ? "cash" : ""} onChange={(next) => { setGiven(null); setTab(next); }} />
      {history ? <HistoryPanel store={store} /> : cash ? <CashboxPanel /> : (
        <div className="lg:grid lg:grid-cols-[minmax(340px,466fr)_minmax(0,636fr)] lg:items-start lg:gap-5">
          <div>
            {given && <div role="status" className="mb-3.5"><Notice tone="ok" title={given} action={cargo && <Link href={cargo.href} prefetch={false} className={buttonClass({ size: "sm" })}>{cargo.label} руу буцах<LinkPending /></Link>}>Жагсаалт шинэчлэгдсэн.</Notice></div>}
            <Panel className="overflow-clip">
              <form className="flex flex-col gap-2.5 p-3.5 lg:p-5" onSubmit={(event) => { event.preventDefault(); void search(); }}>
                <div className="flex gap-2">
                  <SearchField value={text} onChange={(value) => { setText(value); if (!value && (page.q || page.scan || page.person)) openTarget({}); }} maxLength={80} placeholder="Утас, нэр" className="flex-1" />
                  {text.trim().length > 1 && text !== (page.q || page.code) && <Button type="submit" variant="outline" className="min-h-[52px]!">Хайх</Button>}
                </div>
                {scanning ? (
                  <div>
                    <QrScanner onResult={(value) => { if (value.trim()) open({ scan: orderCodeOf(value) }); }} />
                    <p className="mt-2 mb-2.5 text-center text-[15px] text-ink-2">Уншихад энэ хүний бэлэн бүх бараа нээгдэнэ. Камер ажиллахгүй бол нэр, утсаар нь хайна.</p>
                    <Button full variant="outline" onClick={() => setScanning(false)}>Скан хаах</Button>
                  </div>
                ) : <Button full className="min-h-[50px]!" onClick={() => setScanning(true)}><QrCode className="size-5" aria-hidden />QR уншуулах</Button>}
                {lookError && !target && <ErrorNote onRetry={page.look}>{lookError}</ErrorNote>}
              </form>
              {people ? <PeopleList people={people} onOpen={(customer) => open({ q: page.q, customer })} onBack={() => open({})} /> : (
                <>
                  {page.listError && <div className="p-3.5 lg:px-5"><ErrorNote onRetry={page.loadPending}>{page.listError}</ErrorNote></div>}
                  <Stale busy={pending !== null && (page.listLoading || (looking && !target && !wide))}>
                    {pending === null ? !page.listError && <div aria-hidden className="flex flex-col gap-3 p-3.5 lg:px-5">{Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-[60px]" />)}</div>
                      : pending.rows.length === 0 ? <Empty>Олгохоор хүлээж байгаа хүн алга.</Empty>
                      : <PendingList rows={pending.rows} total={pending.total} currentId={target?.customerId ?? null} onOpen={(person) => open({ person })} onMore={page.loadMore} />}
                  </Stale>
                </>
              )}
            </Panel>
          </div>
          {wide && (detail ?? (looking && !people ? <HandoverDetailSkeleton /> : <Panel><Empty>Зүүн талаас хүнээ сонгох, эсвэл QR уншуулна уу.</Empty></Panel>))}
        </div>
      )}
    </div>
  );
}
