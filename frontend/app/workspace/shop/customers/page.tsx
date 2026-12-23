"use client";

import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { SearchField } from "@/components/admin/SearchField";
import { TaskTabs } from "@/components/admin/TaskTabs";
import Link from "next/link";
import { deferEffect } from "@/lib/deferEffect";
import { useCallback, useEffect, useState } from "react";
import { OrderDetail } from "@/features/orders/components/OrderDetail";
import { BankAccountFields } from "@/components/BankAccountFields";
import { LocationFields } from "@/components/LocationFields";
import {
  Metric,
  OrderBadge,
  LeasingBadge,
  PageHead,
  Table,
  Td,
  Th,
} from "@/components/admin/shared";
import {
  Button,
  Card,
  Empty,
  ErrorNote,
  Field,
  Input,
  Skeleton,
  Toggle,
} from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { canViewCustomerBank, isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { useDeferredReload } from "@/lib/useDeferredReload";
import { dayLabel, money, phoneLabel } from "@/lib/format";
import { UB_DISTRICTS } from "@/lib/locations";
import { useToast } from "@/lib/toast";
import type { AdminCustomer, OrderItem } from "@/types";

type CustomerOrder = {
  id: string;
  code: string;
  status: import("@/types").OrderStatus;
  statusLabel: string;
  isLeasing?: boolean;
  subtotal: number;
  dueAmount: number;
  fulfilment: string | null;
  items: OrderItem[];
  createdAt: string;
};

type CustomerDetail = AdminCustomer & {
  stats: {
    orderCount: number;
    totalSpent: number;
    handedOver: number;
    cancelled: number;
    lastOrderAt: string | null;
  };
  orders: CustomerOrder[];
};

export default function CustomersPage() {
  const toast = useToast();
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const [rows, setRows] = useState<AdminCustomer[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useWorkspaceQuery("q", "", true);
  const [phoneFilter, setPhoneFilter] = useWorkspaceQuery("phone", "all", true);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useWorkspaceQuery("id");
  const [openOrderId, setOpenOrderId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 350);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    setError(null);
    setRefreshing(true);
    try {
      const list = await adminApi.customers({
        q: query || undefined,
        phone: phoneFilter === "unverified" ? "unverified" : undefined,
        pageSize: 100,
      });
      setRows(list.data);
      setTotal(list.meta?.total ?? list.data.length);
    } catch (e) {
      const message = e instanceof ApiError ? e.message : "Ачаалж чадсангүй.";
      setError(message);
      toast.error(message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [query, phoneFilter, toast]);

  const markChanged = useDeferredReload(load, !openId && !openOrderId);

  useEffect(() => deferEffect(() => { void load(); }), [load]);

  useEffect(
    () =>
      deferEffect(() => {
        try {
          const id = sessionStorage.getItem("itgel.admin.openCustomer");
          if (id) {
            sessionStorage.removeItem("itgel.admin.openCustomer");
            setOpenId(id);
          }
        } catch {
          /* ignore */
        }
      }),
    [setOpenId],
  );

  if (openOrderId) {
    return (
      <OrderDetail
        orderId={openOrderId}
        workspace="shop"
        onClose={() => setOpenOrderId(null)}
        onChanged={markChanged}
      />
    );
  }

  if (openId) {
    return (
      <CustomerDetailView
        key={openId}
        customerId={openId}
        onBack={() => {
          setOpenId(null);
          void load();
        }}
        onOpenOrder={setOpenOrderId}
      />
    );
  }

  const spent = rows.reduce((sum, r) => sum + r.totalSpent, 0);
  const repeat = rows.filter((r) => r.orderCount > 1).length;

  return (
    <div>
      <PageHead
        title="Хэрэглэгчид"
        hint="Нэр, утас, и-мэйлээр хайж, захиалга болон төлбөрийн түүхийг нээнэ."
        actions={
          canWrite ? (
          <Button onClick={() => setCreating((v) => !v)}>
            {creating ? "Болих" : "Хэрэглэгч нэмэх"}
          </Button>
          ) : undefined
        }
      />

      {canWrite && creating && (
        <CreateCustomerForm
          onCreated={(id) => {
            setCreating(false);
            void load();
            setOpenId(id);
          }}
          onCancel={() => setCreating(false)}
        />
      )}

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Нийт хэрэглэгч" value={total} />
        <Metric label="Давтан захиалагч" value={repeat} tone="ok" />
        <Metric label="Нийт зарцуулалт" value={money(spent)} sub="Энэ хуудсанд" />
        <Metric
          label="Дундаж"
          value={money(rows.length ? Math.round(spent / rows.length) : 0)}
        />
      </div>

      <TaskTabs
        label="Хэрэглэгчийн шүүлт"
        value={phoneFilter}
        onChange={setPhoneFilter}
        items={[
          { id: "all", label: "Бүгд" },
          { id: "unverified", label: "Утас баталгаажаагүй" },
        ]}
      />

      <div className="mb-4 flex max-w-[420px] items-center gap-2">
        <div className="flex-1">
          <SearchField value={search} onChange={setSearch} placeholder="И-мэйл, нэр эсвэл утас" />
        </div>
        {refreshing && <span className="text-[13px] text-muted">Шинэчилж байна…</span>}
      </div>

      {error && (
        <div className="mb-4">
          <ErrorNote>{error}</ErrorNote>
        </div>
      )}

      {loading && rows.length === 0 ? (
        <div className="flex flex-col gap-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-[12px]" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <Empty>Хэрэглэгч олдсонгүй.</Empty>
      ) : (
        <>
          <div className="hidden md:block">
            <Table>
              <thead>
                <tr>
                  <Th>Нэр</Th>
                  <Th>И-мэйл</Th>
                  <Th>Утас</Th>
                  <Th>Захиалга</Th>
                  <Th>Нийт зарцуулалт</Th>
                  <Th>Сүүлд</Th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setOpenId(row.id)}
                    className="cursor-pointer transition-colors hover:bg-surface"
                  >
                    <Td>
                      <span className="underline underline-offset-2">{row.name ?? "—"}</span>
                      {row.email && !row.emailVerified && (
                        <div className="text-[12px] text-warn">И-мэйл баталгаажаагүй</div>
                      )}
                    </Td>
                    <Td className="text-[13px]">{row.email}</Td>
                    <Td className="tnum">
                      {phoneLabel(row.phone)}
                      {!row.phoneVerified && (
                        <div className="text-[12px] text-warn">Утас баталгаажаагүй</div>
                      )}
                    </Td>
                    <Td className="tnum">{row.orderCount}</Td>
                    <Td className="tnum">{money(row.totalSpent)}</Td>
                    <Td className="tnum text-[13px] text-ink-2">
                      {row.lastOrderAt ? dayLabel(row.lastOrderAt) : "—"}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>

          <div className="flex flex-col gap-3 md:hidden">
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                onClick={() => setOpenId(row.id)}
                className="cursor-pointer rounded-[12px] border border-line bg-bg p-4 text-left"
              >
                <div className="text-[15px]">{row.name ?? "Нэргүй"}</div>
                <div className="truncate text-[13px] text-muted">{row.email}</div>
                <div className="tnum text-[13px] text-muted">{phoneLabel(row.phone)}</div>
                {!row.phoneVerified && (
                  <div className="text-[12px] text-warn">Утас баталгаажаагүй</div>
                )}
                <div className="mt-2 flex items-baseline justify-between text-[13px]">
                  <span className="text-muted">{row.orderCount} захиалга</span>
                  <span className="tnum">{money(row.totalSpent)}</span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function CreateCustomerForm({
  onCreated,
  onCancel,
}: {
  onCreated: (id: string) => void;
  onCancel: () => void;
}) {
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async () => {
    setBusy(true);
    try {
      const created = await adminApi.createCustomer({
        email: email.trim(),
        name: name.trim() || null,
        phone: phone.trim() || null,
        emailVerified: true,
      });
      toast.success("Хэрэглэгч үүслээ.");
      onCreated(created.id);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Үүсгэж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-4 flex flex-col gap-3 p-4">
      <div className="text-[15px] font-medium">Шинэ хэрэглэгч</div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="И-мэйл">
          <Input value={email} onChange={setEmail} type="email" placeholder="user@gmail.com" />
        </Field>
        <Field label="Нэр">
          <Input value={name} onChange={setName} placeholder="Нэр" />
        </Field>
        <Field label="Утас" hint="Хоосон бол нэвтрэх боломжгүй — дараа нэмнэ">
          <Input value={phone} onChange={setPhone} inputMode="tel" placeholder="99112233" />
        </Field>
      </div>
      <div className="flex gap-2">
        <Button onClick={save} loading={busy} disabled={!email.trim()}>
          Үүсгэх
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>
          Болих
        </Button>
      </div>
    </Card>
  );
}

function CustomerDetailView({
  customerId,
  onBack,
  onOpenOrder,
}: {
  customerId: string;
  onBack: () => void;
  onOpenOrder: (orderId: string) => void;
}) {
  const [section, setSection] = useState("orders");
  const toast = useToast();
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const [data, setData] = useState<CustomerDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [emailVerified, setEmailVerified] = useState(true);
  const [district, setDistrict] = useState("");
  const [khoroo, setKhoroo] = useState("");
  const [addressText, setAddressText] = useState("");
  const [bankName, setBankName] = useState("");
  const [bankAccountNumber, setBankAccountNumber] = useState("");
  const [bankAccountName, setBankAccountName] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const detail = await adminApi.customer(customerId);
      setData(detail as CustomerDetail);
      setEmail(detail.email ?? "");
      setName(detail.name ?? "");
      setPhone(detail.phone ?? "");
      setEmailVerified(detail.emailVerified);
      setDistrict(detail.address?.district ?? "");
      setKhoroo(detail.address?.khoroo ?? "");
      setAddressText(detail.address?.addressText ?? "");
      setBankName(detail.bank?.name ?? "");
      setBankAccountNumber(detail.bank?.accountNumber ?? "");
      setBankAccountName(detail.bank?.accountName ?? "");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      setLoading(false);
    }
  }, [customerId]);

  useEffect(() => deferEffect(() => { void load(); }), [load]);

  const save = async () => {
    setBusy(true);
    try {
      await adminApi.updateCustomer(customerId, {
        email: email.trim(),
        name: name.trim() || null,
        phone: phone.trim() || null,
        emailVerified,
        district: district.trim() || null,
        khoroo: khoroo.trim() || null,
        addressText: addressText.trim() || null,
        bankName: bankName.trim() || null,
        bankAccountNumber: bankAccountNumber.trim() || null,
        bankAccountName: bankAccountName.trim() || null,
      });
      toast.success("Хэрэглэгч хадгалагдлаа.");
      await load();
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div>
        <Skeleton className="mb-4 h-9 w-40" />
        <Skeleton className="mb-3 h-24" />
        <Skeleton className="h-[240px]" />
      </div>
    );
  }

  if (!data) {
    return (
      <div>
        <Button variant="outline" size="sm" onClick={onBack}>
          ← Буцах
        </Button>
        <div className="mt-4">
          <ErrorNote>{error ?? "Хэрэглэгч олдсонгүй."}</ErrorNote>
        </div>
      </div>
    );
  }

  const debt = data.orders
    .filter((o) => o.status !== "CANCELLED")
    .reduce((sum, o) => sum + Math.max(0, o.dueAmount), 0);

  return (
    <div>
      <div className="mb-4">
        <Button variant="outline" size="sm" onClick={onBack}>
          ← Хэрэглэгчид
        </Button>
      </div>

      <PageHead
        title={data.name ?? data.email ?? "Хэрэглэгч"}
        hint={`${data.email ?? "и-мэйлгүй"} · бүртгэгдсэн ${dayLabel(data.createdAt)}`}
        actions={
          canWrite && section === "profile" ? (
          <Button onClick={save} loading={busy}>
            Хадгалах
          </Button>
          ) : undefined
        }
      />

      <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Metric label="Захиалга" value={data.stats.orderCount} />
        <Metric label="Нийт зарцуулалт" value={money(data.stats.totalSpent)} />
        <Metric label="Хүлээлгэн өгсөн" value={data.stats.handedOver} tone="ok" />
        <Metric label="Дутуу төлбөр" value={money(debt)} tone={debt > 0 ? "warn" : "ok"} />
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        {data.phone && <a href={"tel:" + data.phone} className="inline-flex h-11 items-center rounded-lg border border-line bg-bg px-4 text-[13px] text-ink no-underline">Утасдах · {phoneLabel(data.phone)}</a>}
        {canWrite && <Link href={"/workspace/shop/orders/new?customer=" + encodeURIComponent(data.id)} className="inline-flex h-11 items-center rounded-lg bg-secondary px-4 text-[13px] text-white no-underline">Энэ хэрэглэгчид захиалга нэмэх</Link>}
      </div>
      <TaskTabs value={section} onChange={setSection} items={[{ id: "orders", label: "Захиалгууд", count: data.orders.length }, { id: "due", label: "Дутуу төлбөр", count: data.orders.filter((order) => order.status !== "CANCELLED" && order.dueAmount > 0).length }, { id: "profile", label: "Мэдээлэл засах" }]} />
      <Card className={section === "profile" ? "mb-5 flex flex-col gap-3 p-4" : "hidden"}>
        <div className="text-[15px] font-medium">{canWrite ? "Мэдээлэл засах" : "Мэдээлэл"}</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="И-мэйл">
            <Input value={email} onChange={setEmail} type="email" disabled={!canWrite} />
          </Field>
          <Field label="Нэр">
            <Input value={name} onChange={setName} disabled={!canWrite} />
          </Field>
          <Field
            label="Утас"
            hint={
              canWrite && !data.phoneVerified
                ? "Баталгаажаагүй. Хадгалбал энэ дугаараар нэвтэрдэг болно — эзнийг нь эхэлж шалгаарай."
                : undefined
            }
          >
            <Input value={phone} onChange={setPhone} inputMode="tel" disabled={!canWrite} />
          </Field>
          <Field label="Хаяг" hint="Дэлгэрэнгүй">
            <Input value={addressText} onChange={setAddressText} disabled={!canWrite} />
          </Field>
          <div className="sm:col-span-2">
            <LocationFields
              cityDistricts={UB_DISTRICTS}
              district={district || null}
              onDistrictChange={(v) => setDistrict(v ?? "")}
              khoroo={khoroo}
              onKhorooChange={setKhoroo}
              readOnly={!canWrite}
            />
          </div>
          {canViewCustomerBank(user?.role) && (
          <div className="sm:col-span-2">
            <div className="mb-2 text-[13px] text-ink-2">Буцаалтын данс</div>
            <BankAccountFields
              bankName={bankName}
              accountNumber={bankAccountNumber}
              accountName={bankAccountName}
              onBankName={setBankName}
              onAccountNumber={setBankAccountNumber}
              onAccountName={setBankAccountName}
              disabled={!canWrite}
            />
          </div>
          )}
          {canWrite && (
          <div className="flex items-center justify-between rounded-[8px] border border-line px-3 py-2 sm:col-span-2">
            <Toggle
              label="И-мэйл баталгаажсан"
              checked={emailVerified}
              onChange={setEmailVerified}
            />
          </div>
          )}
        </div>
      </Card>

      <div hidden={section === "profile"}>
      <h2 className="mb-2 text-[16px] font-medium">{section === "due" ? "Төлбөр дутуу захиалгууд" : "Захиалгын түүх"}</h2>
      {data.orders.length === 0 ? (
        <Empty>Захиалга алга.</Empty>
      ) : (
        <Table>
          <thead>
            <tr>
              <Th>Код</Th>
              <Th>Огноо</Th>
              <Th className="text-right">Дүн</Th>
              <Th>Төлөв</Th>
            </tr>
          </thead>
          <tbody>
            {data.orders.filter((order) => section !== "due" || order.status !== "CANCELLED" && order.dueAmount > 0).map((order) => {
              const itemCount = order.items
                .filter((i) => !i.cancelled)
                .reduce((sum, i) => sum + i.qty, 0);
              return (
                <tr
                  key={order.id}
                  onClick={() => onOpenOrder(order.id)}
                  className="cursor-pointer transition-colors hover:bg-surface"
                >
                  <Td>
                    <span className="tnum underline underline-offset-2">{order.code}</span>
                    <div className="text-[12px] text-muted">{itemCount} ш</div>
                    {order.isLeasing ? (
                      <div className="mt-1">
                        <LeasingBadge />
                      </div>
                    ) : null}
                  </Td>
                  <Td className="tnum text-[13px] text-ink-2">{dayLabel(order.createdAt)}</Td>
                  <Td className="text-right">
                    <span className="tnum">{money(order.subtotal)}</span>
                    {order.dueAmount > 0 && (
                      <div className="tnum text-[12px] text-warn">
                        дутуу {money(order.dueAmount)}
                      </div>
                    )}
                  </Td>
                  <Td>
                    <OrderBadge status={order.status} />
                  </Td>
                </tr>
              );
            })}
          </tbody>
        </Table>
      )}
      </div>
    </div>
  );
}
