"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, ChevronRight, QrCode, RefreshCw, Search } from "lucide-react";
import { PageHead, Pager } from "@/components/admin/shared";
import { useSearchDialog } from "@/components/admin/WorkspaceShell";
import { Button, buttonClass, Empty, ErrorNote, IconButton, LinkButton, LinkPending, Pressable, Skeleton, Slant, Stale } from "@/components/ui";
import { CheckIcon, MessageIcon } from "@/components/ui/icons";
import { PaymentAlerts } from "@/features/orders/components/PaymentAlerts";
import { adminApi, leasingApi, ApiError } from "@/lib/api";
import { isOwner } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { deferEffect } from "@/lib/deferEffect";
import { money, recentLabel, todayLabel } from "@/lib/format";
import { smsStatusLabel } from "@/lib/smsStatus";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { rememberCounts } from "@/lib/workspaceCounts";
import { normalizeWorkHref } from "@/lib/workspaceNavigation";

export type TodayCard = { key: string; label: string; count: number; amount: number | null;
  paidAmount?: number | null; remainingAmount?: number | null; href: string };
type TodayRow = { id: string; title?: string; amount?: number; paidAmount?: number; remainingAmount?: number; label?: string; href?: string;
  at?: string | null; purpose?: string; status?: string; error?: string; createdAt?: string; relatedId?: string | null; relatedType?: string | null };

/** `urgent` — улаан мөр. `clear` — ажилгүй үед доод мөрөнд нэг дор хэлэх нэр. */
const WORK: Record<string, { hint: string; clear: string; urgent?: boolean; priority: number }> = {
  sms_blocked: { hint: "Нэвтрэх код, мэдэгдэл явахгүй байна. Шалтгааныг нь засна", clear: "SMS саад", urgent: true, priority: 0 },
  money_exception: { hint: "Цуцлагдсан захиалгад орсон мөнгө, зөрүү", clear: "шалгах төлбөр", urgent: true, priority: 1 },
  due_today: { hint: "Хуваарьт төлөлтийг шалгаж, сануулна", clear: "өнөөдрийн төлөлт", priority: 2 },
  arrived_unhanded: { hint: "Агуулахад байна", clear: "олгоогүй бараа", priority: 3 },
  short_cargo: { hint: "Ирсэн, захиалсан тоо зөрсөн багц", clear: "дутуу ачаа", priority: 4 },
  unlinked_batch: { hint: "Багцад холбогдоогүй бараатай", clear: "холбоос дутуу багц", priority: 5 },
  unpaid_itgel: { hint: "Лизингээс Итгэлд төлөөгүй", clear: "төлөөгүй тооцоо", priority: 6 },
  sms_failed: { hint: "Мэдэгдэл хүрээгүй хүмүүс", clear: "амжилтгүй SMS", priority: 7 },
  sms_unknown: { hint: "Хүргэлтийн хариу ирээгүй", clear: "тодорхойгүй SMS", priority: 8 },
};
const purposeLabel = (value?: string) => value?.includes("arrival") ? "Бараа ирсэн мэдэгдэл" : value?.includes("otp") ? "Нэвтрэх код" : "Төлбөрийн мэдэгдэл";
const clock = new Intl.DateTimeFormat("mn-MN", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Ulaanbaatar" });
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Лизингийн порталын холбоос. Сервер тооцоог үндсэн админы хуудас руу заадаг ч лизингийн админ тэнд орох эрхгүй:
 * тооцоо нь өөрийнх нь «Итгэлд төлөх», зөрүүг эзэмшигч л шийднэ. Хоосон бол товч гарахгүй.
 */
function leasingHref(key: string, href: string | undefined, owner: boolean): string | undefined {
  if (key === "unpaid_itgel") return "/workspace/leasing/itgel";
  if (key === "money_exception" && !owner) return undefined;
  if (href === "/workspace/leasing") return `${href}?goods=all`;
  return href?.startsWith("/workspace/leasing/today") ? "/workspace/leasing/sms" : href;
}
/** Төлөлтийн мөрд үлдсэн нь, SMS-ийн мөрд захиалга руу нь орох холбоос. */
const leasingRow = (row: TodayRow, key: string, owner: boolean): TodayRow => ({
  ...row,
  amount: row.remainingAmount ?? row.amount,
  label: [row.label, row.paidAmount && (row.remainingAmount ? `${money(row.paidAmount)} төлсөн` : "өнөөдрийнхөө төлөлтийг төлсөн")].filter(Boolean).join(", "),
  href: row.relatedType === "order" && row.relatedId ? `/workspace/leasing?order=${encodeURIComponent(row.relatedId)}` : leasingHref(key, row.href, owner),
});

function detailOf(card: TodayCard): string {
  if (card.key === "arrived_unhanded" && card.amount != null) return `${card.amount} ширхэг агуулахад байна`;
  if (card.paidAmount != null && card.remainingAmount != null) return `Төлсөн ${money(card.paidAmount)}, үлдсэн ${money(card.remainingAmount)}`;
  if (card.amount != null) return money(card.amount);
  return WORK[card.key]?.hint ?? "Жагсаалтаа нээж шалгана";
}

export function TodayWorkBoard({ portal }: { portal: "shop" | "leasing" }) {
  const { user } = useAdminSession();
  const showSearch = useSearchDialog();
  const [day, setDay] = useState<string | null>(null);
  const [cards, setCards] = useState<TodayCard[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ownerQuery, setOwner] = useWorkspaceQuery("owner");
  const ownerAdminId = isOwner(user?.role) ? ownerQuery : "";
  const [owners, setOwners] = useState<{ id: string; name: string }[]>([]);
  const [openKey] = useWorkspaceQuery("card");
  const [pageQuery, setPage] = useWorkspaceQuery("page", "1");
  const page = Math.max(1, Number.isSafeInteger(Number(pageQuery)) ? Number(pageQuery) : 1);
  const [rows, setRows] = useState<TodayRow[] | null>(null);
  const [rowsFor, setRowsFor] = useState("");
  const [rowsBusy, setRowsBusy] = useState(false);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [pages, setPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const countRequest = useRef(0);
  const rowRequest = useRef(0);
  const leasing = portal === "leasing";
  const hrefOf = (card: TodayCard) => (leasing ? leasingHref(card.key, card.href, isOwner(user?.role)) : normalizeWorkHref(card.href));
  // Шалгах төлбөрийг шийдэх товчтой нь хамт гаргана: ерөнхий мөрийн жагсаалт татахгүй.
  const showsAlerts = portal === "shop" && openKey === "money_exception";

  const load = useCallback(async () => {
    const request = ++countRequest.current;
    setError(null); setRefreshing(true);
    try {
      const api = portal === "leasing" ? leasingApi : adminApi;
      const data = await api.todayWork({ ownerAdminId: ownerAdminId || undefined });
      if (request !== countRequest.current) return;
      setDay(data.day); setCards(data.cards);
      setUpdatedAt(clock.format(new Date()));
      const countOf = (key: string) => data.cards.find((card) => card.key === key)?.count;
      if (portal === "shop" && !ownerAdminId) rememberCounts({ alerts: countOf("money_exception"), handover: countOf("arrived_unhanded") });
    } catch (e) {
      if (request === countRequest.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally { if (request === countRequest.current) setRefreshing(false); }
  }, [portal, ownerAdminId]);
  useEffect(() => {
    const requests = countRequest;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [load]);
  useEffect(() => {
    if (!isOwner(user?.role)) return;
    let active = true;
    const request = portal === "leasing" ? leasingApi.itgelOperators() : adminApi.leasingSettlementOperators();
    void request.then((list) => { if (active) setOwners(list.map((op) => ({ id: op.id, name: op.name }))); }).catch(() => undefined);
    return () => { active = false; };
  }, [user?.role, portal]);
  const loadRows = useCallback(async () => {
    const request = ++rowRequest.current;
    setRowsError(null);
    if (!openKey || showsAlerts) return;
    setRowsBusy(true);
    try {
      const api = portal === "leasing" ? leasingApi : adminApi;
      const result = await api.todayWorkRows({ card: openKey, ownerAdminId: ownerAdminId || undefined, page });
      if (request !== rowRequest.current) return;
      setRows(result.data); setRowsFor(openKey); setPages(result.meta?.pages ?? 1); setTotal(result.meta?.total ?? 0);
    } catch (e) { if (request === rowRequest.current) setRowsError(e instanceof ApiError ? e.message : "Жагсаалт ачаалж чадсангүй."); }
    finally { if (request === rowRequest.current) setRowsBusy(false); }
  }, [portal, ownerAdminId, openKey, page, showsAlerts]);
  useEffect(() => {
    const requests = rowRequest;
    const cancel = deferEffect(() => { void loadRows(); });
    return () => { cancel(); requests.current++; };
  }, [loadRows]);

  const openCard = (key: string) => updateWorkspaceQuery({ card: key, page: null });
  const closeCard = () => updateWorkspaceQuery({ card: null, page: null });
  const current = cards?.find((card) => card.key === openKey);
  const tasks = (cards ?? []).filter((card) => card.key !== "collected_today").sort((a, b) => (WORK[a.key]?.priority ?? 99) - (WORK[b.key]?.priority ?? 99));
  const waiting = tasks.filter((card) => card.count > 0);
  const clear = tasks.filter((card) => card.count === 0).map((card) => WORK[card.key]?.clear ?? card.label.toLowerCase());
  const paid = cards?.find((card) => card.key === "collected_today");
  const shownRows = rowsFor === openKey ? rows : null;
  const today = day ? new Date(`${day}T04:00:00Z`) : null;
  const link = current && hrefOf(current);
  const money0 = (big: string) => paid && (
    <Pressable onClick={() => openCard(paid.key)} className="flex flex-col rounded-[10px] text-left lg:items-end lg:text-right">
      <span className="tnum text-[15px] text-ink-2">Өнөөдөр орсон төлбөр<span className="max-lg:hidden">, {paid.count} гүйлгээ</span></span>
      <span className={`tnum leading-[1.15] font-extrabold tracking-[-0.03em] text-ok ${big}`}>{money(paid.amount ?? 0)}</span>
      <span className="tnum text-[15px] text-ink-2 lg:hidden">{paid.count} гүйлгээ</span>
    </Pressable>
  );

  return (
    <div>
      <div className={openKey ? "max-lg:hidden" : ""}>
        <PageHead
          title="Өнөөдрийн ажил"
          hint={<span className="tnum flex flex-wrap items-center gap-x-1">{today ? todayLabel(today) : "Өнөөдрийн хийх зүйлс"}{leasing && paid && <>. <LinkButton onClick={() => openCard(paid.key)}>Өнөөдөр орсон төлбөр {money(paid.amount ?? 0)}</LinkButton></>}{updatedAt && <span className="max-lg:hidden">{leasing && paid ? "" : ". "}Сүүлд шинэчилсэн {updatedAt}</span>}<IconButton label="Шинэчлэх" loading={refreshing} onClick={() => Promise.all([load(), loadRows()])} className="-my-2.5"><RefreshCw className="size-[18px]" aria-hidden /></IconButton></span>}
          actions={!leasing && <div className="max-lg:hidden">{money0("text-[34px]")}</div>}
        />
        <div className="mb-4 flex gap-2 lg:hidden">
          <Pressable onClick={() => showSearch(true)} aria-label="Хурдан хайлт" className="flex h-[52px] flex-1 items-center gap-3 rounded-[12px] border border-muted bg-bg px-4 text-left text-[16px] text-ink-2"><Search className="size-5" aria-hidden />Код, нэр, утас</Pressable>
          {portal === "shop" && <Link href="/workspace/shop/handover" prefetch={false} aria-label="QR уншуулж олгох" className="press relative grid size-[52px] shrink-0 place-items-center rounded-[12px] bg-primary text-secondary active:bg-primary-muted"><QrCode className="size-6" aria-hidden /><LinkPending /></Link>}
        </div>
        {isOwner(user?.role) && (
          <label className="mb-4 flex items-center gap-2 text-[15px] text-ink-2">Хариуцагч
            <select aria-label="Хариуцагчаар шүүх" value={ownerAdminId} onChange={(e) => { setOwner(e.target.value); setPage("1"); }} className="h-11 min-w-0 rounded-[10px] border border-muted bg-bg px-3 text-[16px] text-ink">
              <option value="">Бүх хариуцагч</option>{owners.map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
            </select>
          </label>
        )}
      </div>
      {error && <div className="mb-4"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      <div className={`grid gap-5 lg:items-start ${openKey ? "lg:grid-cols-[minmax(0,460fr)_minmax(0,642fr)]" : "lg:max-w-[760px]"}`}>
        <div className={openKey ? "max-lg:hidden" : ""}>
          {cards === null ? !error && <Skeleton className="h-[380px] rounded-[14px]" /> : (
            <Stale busy={refreshing}>
              {tasks.length === 0 ? <Empty>Энэ эрхээр харах ажлын жагсаалт алга.</Empty> : (
                <div className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-bg">
                  {waiting.map((card) => {
                    const urgent = WORK[card.key]?.urgent;
                    const on = openKey === card.key;
                    return (
                      <Pressable key={card.key} onClick={() => openCard(card.key)} aria-pressed={on} className={`flex min-h-[75px] w-full items-center gap-3.5 py-3 pr-4 pl-3.5 text-left lg:min-h-[85px] lg:pl-4 ${urgent ? "bg-danger-bg" : on ? "bg-primary-soft" : "hover:bg-surface active:bg-primary-soft"}`}>
                        <Slant className={`tnum h-12 w-[62px] text-[21px] font-extrabold lg:h-14 lg:w-[74px] lg:text-[26px] ${urgent ? "bg-danger text-white" : "bg-secondary-soft text-secondary"}`}>{card.count}</Slant>
                        <span className="min-w-0 flex-1">
                          <span className={`block text-[16px] leading-tight font-bold lg:text-[18px] ${urgent ? "text-danger" : ""}`}>{card.label}</span>
                          <span className="tnum mt-1 block text-[14px] leading-snug text-ink-2 lg:text-[15px]">{detailOf(card)}</span>
                        </span>
                        <ChevronRight className="size-5 shrink-0" aria-hidden />
                      </Pressable>
                    );
                  })}
                  {clear.length > 0 && <div className="flex items-start gap-2 px-5 py-3.5 text-[15px] text-ok"><CheckIcon /><span>{capital(clear.join(", "))} алга</span></div>}
                </div>
              )}
              {paid && !leasing && <div className="mt-4 rounded-[14px] border border-line bg-bg p-4 lg:hidden">{money0("text-[34px]")}</div>}
            </Stale>
          )}
        </div>
        {openKey && (
          <section aria-label={current?.label ?? "Ажлын жагсаалт"}>
            <div className="lg:hidden"><PageHead title={current?.label ?? "Жагсаалт"} back={{ label: "Өнөөдрийн ажил", onClick: closeCard }} /></div>
            <div className="overflow-hidden rounded-[14px] border border-line bg-bg">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3 lg:px-6">
                <h2 className="m-0 text-[20px] font-bold text-secondary max-lg:sr-only">{current?.label ?? "Жагсаалт"}{!showsAlerts && total > 0 && shownRows ? `, ${total}` : ""}</h2>
                <div className="flex flex-wrap gap-2">
                  {link && (leasing && openKey === "due_today"
                    ? <Link href={link} prefetch={false} className={buttonClass({ size: "sm" })}><MessageIcon />SMS сануулах<LinkPending /></Link>
                    : <Link href={link} prefetch={false} className={buttonClass({ size: "sm", variant: "outline" })}>Ажлын хуудас<ArrowRight className="size-4" aria-hidden /><LinkPending /></Link>)}
                  <Button size="sm" variant="ghost" className="max-lg:hidden" onClick={closeCard}>Хаах</Button>
                </div>
              </div>
              {showsAlerts ? <PaymentAlerts embedded onChanged={load} /> : <>
                {rowsError && <div className="p-4"><ErrorNote onRetry={loadRows}>{rowsError}</ErrorNote></div>}
                {shownRows === null ? !rowsError && <div className="p-4"><Skeleton className="h-40" /></div> : shownRows.length === 0 ? <Empty>Энэ жагсаалтад хийх ажил алга.</Empty> : (
                  <Stale busy={rowsBusy}><ul className="m-0 list-none divide-y divide-line p-0">{shownRows.map((row) => <WorkRow key={row.id} row={leasing ? leasingRow(row, openKey, isOwner(user?.role)) : row} pieces={openKey === "arrived_unhanded"} soft={leasing} />)}</ul></Stale>
                )}
                <div className="px-4 pb-4"><Pager page={page} pages={shownRows ? pages : 1} onPage={(next) => setPage(String(next))} busy={rowsBusy} /></div>
              </>}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}

function WorkRow({ row, pieces, soft }: { row: TodayRow; pieces: boolean; soft: boolean }) {
  const at = row.at ?? row.createdAt;
  const title = row.title ?? row.label ?? purposeLabel(row.purpose);
  const detail = [row.title || row.purpose ? row.label : null, row.status ? smsStatusLabel(row.status) : null, at ? recentLabel(at) : null].filter(Boolean).join(", ");
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 lg:px-6">
      <div className="min-w-0 flex-1 basis-28">
        <div className="tnum text-[17px] font-bold">{title}</div>
        {detail && <div className="tnum mt-0.5 text-[15px] text-ink-2">{detail}</div>}
        {row.error && <div className="mt-1 text-[15px] wrap-break-word text-danger">{row.error}</div>}
      </div>
      {row.amount != null && <span className="tnum text-[17px] font-bold">{pieces ? `${row.amount} ширхэг` : money(row.amount)}</span>}
      {row.href && <Link href={normalizeWorkHref(row.href)} prefetch={false} className={buttonClass({ size: "sm", variant: soft ? "soft" : "outline" })}>Нээх<LinkPending /></Link>}
    </li>
  );
}
