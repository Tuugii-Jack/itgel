"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { useCallback, useState } from "react";
import { BankAccountFields } from "@/components/BankAccountFields";
import { LocationFields } from "@/components/LocationFields";
import { CallButton, LeasingBadge, OrderBadge, PageHead, Panel } from "@/components/admin/shared";
import { Stats } from "@/components/admin/Stats";
import { Button, buttonClass, Confirm, Empty, ErrorNote, Field, Input, LinkPending, Skeleton, Stale, Tabs, Toggle } from "@/components/ui";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { canViewCustomerBank, isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { ApiError } from "@/lib/api";
import { customerNameLabel, dayKey, money, phoneLabel, relativeDay } from "@/lib/format";
import { formatPlaceLine, UB_DISTRICTS } from "@/lib/locations";
import { useToast } from "@/lib/toast";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { useWide } from "@/lib/useWide";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { changesOf, formOf, phoneDigits, type CustomerDetail as Customer, type CustomerForm, type CustomerOrder } from "../form";
import { useCustomer } from "../hooks/useCustomer";

export const owes = (order: CustomerOrder) => order.status !== "CANCELLED" && order.dueAmount > 0;

export function CustomerDetail({ id, onBack, onChanged }: { id: string; onBack: () => void; onChanged: () => void }) {
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const { data, loading, error, load, save } = useCustomer(id);
  const [orderId] = useWorkspaceQuery("order");
  const [filter] = useWorkspaceQuery("orders");
  const refresh = useCallback(() => { onChanged(); return load(); }, [load, onChanged]);
  // Захиалга дээр юм өөрчлөөд буцахад л тоо шинэчлэгдэнэ.
  const orderChanged = useDeferredReload(refresh, !orderId);
  const back = { label: "Хэрэглэгчид", onClick: onBack };
  const order = orderId && <OrderDetail orderId={orderId} workspace="shop" backLabel={customerNameLabel(data?.name)} onChanged={orderChanged} onClose={() => { updateWorkspaceQuery({ order: null }); }} />;

  if (!data) {
    return <>{order}<div hidden={Boolean(orderId)}>{error ? <><PageHead title="Хэрэглэгч" back={back} /><ErrorNote onRetry={load}>{error}</ErrorNote></> : <DetailSkeleton back={back} />}</div></>;
  }
  const debt = data.orders.filter(owes).reduce((sum, row) => sum + row.dueAmount, 0);
  const [year, month] = dayKey(data.createdAt).split("-");
  const place = [data.address?.district && formatPlaceLine(data.address.district, data.address.khoroo), data.address?.addressText?.trim()].filter(Boolean).join(", ");

  return (
    <>
      {order}
      {/* Захиалга нээлттэй байхад ч үлдэнэ: бичиж байсан зүйл арилахгүй. */}
      <div hidden={Boolean(orderId)}>
        <PageHead title={<span className="wrap-anywhere">{customerNameLabel(data.name)}</span>} back={back} />
        {error && <div className="mb-3.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
        <Stale busy={loading} className="flex flex-col">
          <div className="flex flex-col gap-3.5 lg:gap-5">
            <Panel className="flex flex-wrap items-center justify-between gap-3.5 p-4 lg:px-6 lg:py-5">
              <div className="min-w-0 flex-1 basis-64">
                <div className="tnum text-[28px] leading-tight font-extrabold tracking-[-0.02em] text-secondary">{data.phone ? phoneLabel(data.phone) : "Утасгүй"}</div>
                <div className="mt-0.5 text-[16px] leading-[1.45] wrap-anywhere text-ink-2">{place && `${place}. `}{Number(year)} оны {Number(month)}-р сараас хойш</div>
                {!canWrite && data.email && <div className="text-[16px] wrap-anywhere text-ink-2">{data.email}</div>}
                {data.phone && !data.phoneVerified && <div className="text-[15px] font-semibold text-warn">Утас баталгаажаагүй</div>}
              </div>
              <div className="flex flex-wrap gap-2">
                <CallButton name={data.name} phone={data.phone} text className="rounded-[10px]! text-[16px]!" />
                {canWrite && <Link href={`/workspace/shop/orders/new?customer=${encodeURIComponent(data.id)}`} prefetch={false} className={buttonClass()}><Plus className="size-5" aria-hidden />Захиалга нэмэх<LinkPending /></Link>}
              </div>
            </Panel>

            <div className={canWrite ? "grid gap-3.5 lg:grid-cols-[minmax(0,676fr)_minmax(0,427fr)] lg:items-start lg:gap-5" : ""}>
              <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
                <Stats label="Захиалгын тоо" items={[
                  { label: "Захиалга", value: data.stats.orderCount },
                  { label: "Нийт", value: money(data.stats.totalSpent) },
                  { label: "Дутуу", value: money(debt), tone: debt > 0 ? "warn" : undefined },
                  { label: "Өгсөн", value: data.stats.handedOver },
                ]} />
                <CustomerOrders orders={data.orders} due={filter === "due"} />
              </div>
              {canWrite && <Info data={data} canBank={canViewCustomerBank(user?.role)} onSave={async (body) => { await save(body); onChanged(); }} />}
            </div>
          </div>
        </Stale>
      </div>
    </>
  );
}

function Money({ order }: { order: CustomerOrder }) {
  const due = order.dueAmount;
  const line = order.status === "CANCELLED" ? null : due > 0 ? <span className={order.payPlan?.overdue ? "text-danger" : "text-warn"}>{money(due)} дутуу{order.payPlan?.overdue && ", хоцорсон"}</span> : due < 0 ? <span className="text-info">{money(-due)} илүү төлсөн</span> : <span className="text-ok">Үлдэгдэлгүй</span>;
  return <span className="tnum block min-w-0"><strong className="block text-[16px] font-bold max-lg:text-[18px]">{money(order.subtotal)}</strong><span className="block text-[14px] font-semibold empty:hidden">{line}</span></span>;
}

/** Захиалга доторх бараа: зургийг сервер энд өгдөггүй тул нэрээр нь. */
function Goods({ order }: { order: CustomerOrder }) {
  const items = order.items.filter((item) => !item.cancelled);
  const qty = items.reduce((sum, item) => sum + item.qty, 0);
  return <><span className="tnum block text-[15px] text-ink-2">{relativeDay(order.createdAt)}, {qty} ш</span>{items[0] && <span className="block truncate text-[14px] text-ink-2">{items[0].name}{items.length > 1 && `, дахиад ${items.length - 1}`}</span>}</>;
}

export function CustomerOrders({ orders, due }: { orders: CustomerOrder[]; due: boolean }) {
  const wide = useWide();
  const rows = due ? orders.filter(owes) : orders;
  const open = (id: string) => updateWorkspaceQuery({ order: id });
  const button = (order: CustomerOrder) => <Button size="sm" variant="outline" aria-label={`${order.code} нээх`} onClick={() => open(order.id)}>Нээх</Button>;
  const cell = "border-t border-line px-3 py-3 align-middle";
  const head = "bg-surface px-3 py-[11px] text-left text-[14px] font-semibold text-ink-2";
  return (
    <section aria-label="Захиалгууд" className="lg:overflow-clip lg:rounded-[14px] lg:border lg:border-line lg:bg-bg">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 lg:mb-0 lg:px-5 lg:py-3">
        <h2 className="m-0 text-[19px] leading-tight font-bold text-secondary lg:text-[20px]">Захиалгууд</h2>
        {orders.length > 0 && <Tabs chips label="Захиалгын шүүлт" value={due ? "due" : ""} onChange={(next) => updateWorkspaceQuery({ orders: next || null })} items={[{ id: "", label: "Бүгд", count: orders.length }, { id: "due", label: "Дутуу төлбөртэй", count: orders.filter(owes).length }]} />}
      </div>
      {rows.length === 0 ? <Empty>{due ? "Дутуу төлбөртэй захиалга алга." : "Захиалга алга."}</Empty>
        : wide ? (
          <table className="w-full table-fixed border-separate border-spacing-0 text-[15px] leading-[1.4]">
            <thead><tr><th className={`${head} pl-5`}>Захиалга</th><th className={`${head} w-[25%]`}>Явц</th><th className={`${head} w-[24%]`}>Дүн</th><th className={`${head} w-[104px] pr-5`}><span className="sr-only">Үйлдэл</span></th></tr></thead>
            <tbody>{rows.map((order) => (
              <tr key={order.id} className="hover:bg-surface">
                <td className={`${cell} pl-5`}><strong className="tnum block text-[16px] font-bold">{order.code}</strong><Goods order={order} /></td>
                <td className={cell}><span className="flex flex-wrap gap-1"><OrderBadge status={order.status} label={order.statusLabel} />{order.isLeasing && <LeasingBadge />}</span></td>
                <td className={cell}><Money order={order} /></td>
                <td className={`${cell} pr-5 text-right`}>{button(order)}</td>
              </tr>
            ))}</tbody>
          </table>
        ) : (
          <ul className="m-0 grid list-none grid-cols-1 gap-2.5 p-0 md:grid-cols-2">{rows.map((order) => (
            <li key={order.id} className="flex min-w-0 flex-col rounded-[14px] border border-line bg-bg">
              <div className="min-w-0 flex-1 p-3.5"><strong className="tnum block text-[17px] leading-[1.3] font-bold">{order.code}</strong><Goods order={order} /><span className="mt-2 flex flex-wrap gap-1.5"><OrderBadge status={order.status} label={order.statusLabel} />{order.isLeasing && <LeasingBadge />}</span></div>
              <div className="flex items-center justify-between gap-3 border-t border-line px-3.5 py-2.5"><Money order={order} />{button(order)}</div>
            </li>
          ))}</ul>
        )}
    </section>
  );
}

/** Хэрэглэгчийн мэдээлэл засах. Бичсэн зүйл нь хадгалагдтал, серверээс дахин уншсан ч хэвээр. */
function Info({ data, canBank, onSave }: { data: Customer; canBank: boolean; onSave: (body: ReturnType<typeof changesOf>) => Promise<void> }) {
  const toast = useToast();
  const [edits, setEdits] = useState<Partial<CustomerForm>>({});
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const form = { ...formOf(data), ...edits };
  const set = <K extends keyof CustomerForm>(key: K) => (value: CustomerForm[K]) => { setAsking(false); setEdits((current) => ({ ...current, [key]: value })); };
  const body = changesOf(data, form, canBank);
  const emailGone = Boolean(data.email) && !form.email.trim();
  const newPhone = "phone" in body && data.phone !== null && body.phone !== phoneDigits(data.phone);

  const save = async () => {
    setError(null);
    setSaving(true);
    try {
      await onSave(body);
      setEdits({});
      setAsking(false);
      toast.success("Хэрэглэгч хадгалагдлаа.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    } finally {
      setSaving(false);
    }
  };
  const start = () => {
    if (emailGone) return setError("И-мэйлийг хоосон болгож болохгүй. Өөр хаяг бичнэ үү.");
    if (newPhone) { setError(null); return setAsking(true); }
    return save();
  };

  return (
    <Panel className="p-4 lg:px-6 lg:py-5">
      <h2 className="m-0 mb-3.5 text-[19px] leading-tight font-bold text-secondary lg:text-[20px]">Мэдээлэл</h2>
      <fieldset disabled={saving} className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
        <Field label="Нэр"><Input value={form.name} onChange={set("name")} maxLength={80} /></Field>
        <Field label="Утас" hint={form.phone.trim() && !data.phoneVerified ? "Баталгаажаагүй. Хадгалбал энэ дугаараар нэвтэрдэг болно. Эхлээд эзнийг нь шалгаарай." : "Солихын өмнө эзнийг нь шалгаарай. Энэ дугаараар нэвтэрнэ."}>
          <Input value={form.phone} onChange={set("phone")} inputMode="tel" />
        </Field>
        <Field label={data.email ? "И-мэйл" : "И-мэйл (заавал биш)"}><Input value={form.email} onChange={set("email")} type="email" autoCapitalize="none" /></Field>
        {form.email.trim() && <Toggle label="И-мэйл баталгаажсан" checked={form.emailVerified} onChange={set("emailVerified")} />}
        <LocationFields cityDistricts={UB_DISTRICTS} district={form.district || null} onDistrictChange={(value) => set("district")(value ?? "")} khoroo={form.khoroo} onKhorooChange={set("khoroo")} />
        <Field label="Хаяг"><Input value={form.addressText} onChange={set("addressText")} maxLength={300} placeholder="Байр, орц, тоот" /></Field>
        {canBank && (
          <div className="flex flex-col gap-3 border-t border-line pt-4">
            <h3 className="m-0 text-[16px] font-semibold text-secondary">Буцаалт авах данс</h3>
            <BankAccountFields bankName={form.bankName} accountNumber={form.bankAccountNumber} accountName={form.bankAccountName} onBankName={set("bankName")} onAccountNumber={set("bankAccountNumber")} onAccountName={set("bankAccountName")} />
          </div>
        )}
      </fieldset>
      <div className="mt-4 flex flex-col gap-3">
        {asking && newPhone ? (
          <Confirm question={body.phone ? "Нэвтрэх утсыг солих уу?" : "Нэвтрэх утсыг хасах уу?"} yes={body.phone ? "Тийм, солих" : "Тийм, хасах"} busyText="Хадгалж байна…" onNo={() => setAsking(false)} onYes={save}>
            <span className="tnum">{body.phone ? `${phoneLabel(data.phone)} биш, ${phoneLabel(body.phone)} дугаараар нэвтэрнэ.` : "Шинэ утас нэмэх хүртэл нэвтэрч чадахгүй."} Нэвтэрсэн бүх төхөөрөмжөөсөө гарна.</span>
          </Confirm>
        ) : <Button full disabled={Object.keys(body).length === 0 && !emailGone} onClick={start}>Хадгалах</Button>}
        {error && <ErrorNote>{error}</ErrorNote>}
      </div>
    </Panel>
  );
}

function DetailSkeleton({ back }: { back: { label: string; onClick: () => void } }) {
  return (
    <div role="status" aria-label="Ачаалж байна">
      <PageHead title={<Skeleton className="h-9 w-48" />} back={back} />
      <Skeleton className="mb-3.5 h-[104px] rounded-[14px] lg:mb-5" />
      <div className="grid gap-3.5 lg:grid-cols-[minmax(0,676fr)_minmax(0,427fr)] lg:gap-5"><div className="flex flex-col gap-3.5 lg:gap-5"><Skeleton className="h-[96px] rounded-[14px]" /><Skeleton className="h-[300px] rounded-[14px]" /></div><Skeleton className="h-[640px] rounded-[14px]" /></div>
    </div>
  );
}
