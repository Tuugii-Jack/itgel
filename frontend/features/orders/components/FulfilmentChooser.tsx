"use client";

import { useState } from "react";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { LocationFields } from "@/components/LocationFields";
import { Button, ChoiceCard, ErrorNote, IconButton, LinkButton, Notice, Textarea } from "@/components/ui";
import { BackIcon, StoreIcon, TruckIcon } from "@/components/ui/icons";
import { PaymentPanel } from "@/features/payments/components/PaymentPanel";
import { api, ApiError } from "@/lib/api";
import { DELIVERY_BUSY, DELIVERY_TERMS, movedAlong } from "@/lib/delivery";
import { money } from "@/lib/format";
import { itemNeedsFulfilment, ITEM_FULFILMENT_LABEL } from "@/lib/fulfilment";
import { UB_DISTRICTS } from "@/lib/locations";
import { selectionValues } from "@/lib/options";
import { pruneSelectedIds } from "@/lib/selectedIds";
import { useSession } from "@/lib/session";
import { useToast } from "@/lib/toast";
import type { OrderItem, PublicOrder, Store } from "@/types";
import { lineCargo, unpaidTowardCargo } from "../lib/cargo";

const WRAP = "mx-auto w-full max-w-[1200px] px-4 lg:px-6";
const TITLE = "m-0 text-[20px] leading-tight font-bold tracking-[-0.02em] text-secondary lg:text-[24px]";

/**
 * Ирсэн барааг яаж авахаа сонгоно.
 *
 * Чек хийсэн бараанд доорх арга хамаарна. Карго ирж авахад ч тооцогдоно;
 * хүргэлтээр үлдсэн каргог QPay-ээр төлнө.
 */
export function FulfilmentChooser({
  order,
  store,
  onBack,
  onDone,
}: {
  order: PublicOrder;
  store: Store;
  onBack: () => void;
  onDone: (more?: boolean) => unknown;
}) {
  const session = useSession();
  const toast = useToast();
  const [type, setType] = useState<"PICKUP" | "DELIVERY">("PICKUP");
  const saved = session.me?.address;
  const [district, setDistrict] = useState<string | null>(saved?.district || null);
  const [khoroo, setKhoroo] = useState(saved?.khoroo ?? "");
  const [address, setAddress] = useState(saved?.addressText ?? "");
  const [error, setError] = useState<string | null>(null);
  const [awaitingQpay, setAwaitingQpay] = useState<(PublicOrder & { stay?: boolean }) | null>(
    null,
  );

  const namedDistricts = store.deliveryDistricts ?? [];
  const districts =
    namedDistricts.length > 0
      ? namedDistricts
      : store.deliveryFees.map((d) => d.district);

  const liveItems = order.items.filter((i) => !i.cancelled);
  const pendingItems = liveItems.filter(itemNeedsFulfilment);
  const chosenItems = liveItems.filter(
    (i) =>
      i.fulfilment &&
      (i.itemStatus === "arrived" ||
        i.itemStatus === "handed_over" ||
        (i.arrivedQty ?? 0) > 0),
  );
  const waitingItems = liveItems.filter(
    (i) =>
      i.itemStatus !== "arrived" &&
      i.itemStatus !== "handed_over" &&
      (i.arrivedQty ?? 0) <= 0,
  );

  const pendingKey = pendingItems.map((i) => i.id).sort().join(",");
  // Ихэнх хүн бүгдийг нь зэрэг авна: ирсэн бараа сонгогдсон ирнэ.
  const [selected, setSelected] = useState<Set<string>>(() => new Set(pendingItems.map((item) => item.id)));
  const [seenPendingKey, setSeenPendingKey] = useState(pendingKey);
  if (pendingKey !== seenPendingKey) {
    setSeenPendingKey(pendingKey);
    setSelected(pruneSelectedIds(pendingKey, selected));
  }

  const choose = (next: "PICKUP" | "DELIVERY") => {
    setType(next);
    setError(null);
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectedCount = pendingItems.filter((i) => selected.has(i.id)).length;

  const allCargo = Math.max(
    order.cargoFee ?? 0,
    liveItems.reduce((sum, item) => sum + lineCargo(item), 0),
  );
  const cargoDue = unpaidTowardCargo(order, allCargo, type === "DELIVERY");
  const moved = type === "DELIVERY" ? movedAlong(order, { district, khoroo, address }) : [];
  const needsCargoPay = type === "DELIVERY" && cargoDue > 0;

  const submit = async () => {
    setError(null);
    const itemIds = pendingItems.filter((i) => selected.has(i.id)).map((i) => i.id);
    if (itemIds.length === 0) {
      setError("Авах бараагаа сонгоно уу.");
      return;
    }
    if (type === "DELIVERY" && address.trim() && address.trim().length < 5) {
      setError("Байр, орц, тоотоо дэлгэрэнгүй бичнэ үү.");
      return;
    }
    if (type === "DELIVERY" && (!district || !khoroo.trim() || !address.trim())) {
      setError("Дүүрэг эсвэл аймаг, хороо, хаягаа бүгдийг бөглөнө үү.");
      return;
    }
    try {
      const result = await api.chooseFulfilment(order.code, {
        type,
        itemIds,
        ...(type === "DELIVERY"
          ? {
              payMethod: needsCargoPay ? "QPAY" : undefined,
              district: district ?? undefined,
              khoroo: khoroo.trim() || undefined,
              address: address.trim() || undefined,
            }
          : {}),
      });
      if (type === "DELIVERY" && session.me) {
        await api
          .updateMe({
            district,
            khoroo: khoroo || null,
            addressText: address || null,
          })
          .catch(() => undefined);
      }

      if (needsCargoPay && result.dueAmount > 0) {
        const storageFee = result.storageFee ?? 0;
        setAwaitingQpay({
          ...order,
          fulfilment: "DELIVERY",
          cargoPayMethod: "QPAY",
          dueAmount: result.dueAmount,
          deliveryFee: result.deliveryFee,
          cargoFee: result.cargoFee ?? order.cargoFee,
          storageFee,
          storage: order.storage ? { ...order.storage, fee: storageFee } : order.storage,
          paymentState: "PARTIAL",
          items: order.items.map((item) =>
            itemIds.includes(item.id) ? { ...item, fulfilment: "DELIVERY" } : item,
          ),
          stay: result.canChooseFulfilment,
        });
        return;
      }

      toast.success(
        result.canChooseFulfilment
          ? "Хадгаллаа. Үлдсэн бараагаа сонгоно уу."
          : type === "DELIVERY"
            ? "Хүргэлт сонгогдлоо."
            : "Авах арга хадгалагдлаа.",
      );
      await onDone(result.canChooseFulfilment);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй. Сонгосон зүйл хэвээр байна.");
    }
  };

  if (awaitingQpay) {
    return (
      <>
        <StepBar title="Карго төлөх" onBack={() => onDone(false)} />
        <div className={`${WRAP} flex flex-col gap-6 pt-1 pb-12 lg:pt-11 lg:pb-20`}>
          <p className="m-0 text-[17px] leading-[1.5] text-ink-2">Хүргэлт сонгогдлоо. Каргогоо одоо төлнө үү.</p>
          <PaymentPanel
            order={awaitingQpay}
            store={store}
            onClaimed={() => onDone(awaitingQpay.stay)}
          />
        </div>
      </>
    );
  }

  const netPaid = order.paidAmount - order.refundedAmount;
  const goodsDue = Math.max(0, order.subtotal - netPaid);
  const all = selectedCount === pendingItems.length;
  const storage = order.storage;

  return (
    <>
      <StepBar title="Бараагаа авах" onBack={onBack} />
      <div className={`${WRAP} pt-1 pb-10 lg:pt-11 lg:pb-20`}>
        <LinkButton onClick={onBack} className="mb-4 hidden text-[16px] md:inline-block">Захиалга руу буцах</LinkButton>
        <h1 className="m-0 text-[30px] leading-[1.12] font-extrabold tracking-[-0.035em] text-secondary lg:text-[44px]">{pendingItems.length > 1 ? `${pendingItems.length} бараа тань ирлээ` : "Бараа тань ирлээ"}</h1>
        <p className="tnum mt-2 mb-0 text-[17px] leading-[1.5] text-ink-2">Захиалгын код {order.code}</p>

        <div className="mt-7 lg:grid lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] lg:items-start lg:gap-14">
          <div className="flex flex-col gap-8">
            <section>
              <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-3">
                <h2 className={TITLE}>Аль барааг авах вэ</h2>
                {pendingItems.length > 1 && (
                  <LinkButton className="text-[15px]" onClick={() => setSelected(all ? new Set() : new Set(pendingItems.map((item) => item.id)))}>
                    {all ? "Бүгдийг болих" : "Бүгдийг сонгох"}
                  </LinkButton>
                )}
              </div>
              {pendingItems.map((item) => (
                <label key={item.id} className="press grid min-h-16 grid-cols-[28px_auto_minmax(0,1fr)] sm:grid-cols-[28px_auto_minmax(0,1fr)_auto] items-center gap-3.5 border-t border-line py-3.5">
                  <input type="checkbox" className="m-0 size-7 accent-secondary" checked={selected.has(item.id)} onChange={() => toggle(item.id)} />
                  <ItemText item={item} />
                </label>
              ))}
              {chosenItems.map((item) => (
                <div key={item.id} className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)] sm:grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3.5 border-t border-line py-3.5">
                  <ItemText item={item} />
                </div>
              ))}
              {waitingItems.length > 0 && (
                <p className="m-0 border-t border-line pt-3.5 text-[16px] leading-[1.5] text-ink-2">{waitingItems.map((item) => item.name).join(", ")} ирээгүй байгаа. Ирэхээр нь дахин мэдэгдэнэ.</p>
              )}
              {pendingItems.length > 1 && <p className="mt-3 mb-0 text-[15px] leading-[1.5] text-ink-2">Заримыг нь өөрөө авч, үлдсэнийг хүргүүлж болно: эхлээд нэгийг нь сонгоод баталгаажуулна.</p>}
            </section>

            <section>
              <h2 className={`${TITLE} mb-3`}>Яаж авах вэ</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <ChoiceCard selected={type === "PICKUP"} onSelect={() => choose("PICKUP")} icon={<StoreIcon />} title="Өөрөө очиж авна">
                  <span className="block">{store.address}</span>
                  <span className="block">{store.workHours}</span>
                </ChoiceCard>
                <ChoiceCard selected={type === "DELIVERY"} onSelect={() => choose("DELIVERY")} icon={<TruckIcon />} title="Хүргүүлнэ">
                  Хаягаа бичнэ. Хүргэлтийн мөнгийг хүргэлтийн компани авна.
                </ChoiceCard>
              </div>
              <div className="mt-3 flex flex-col gap-3">
                {store.deliveryBusy && <Notice tone="warn" title="Ачаалал ихтэй">{DELIVERY_BUSY}</Notice>}
                <Notice title="Хүргэлтийн хугацаа">{DELIVERY_TERMS}</Notice>
              </div>
              {type === "DELIVERY" && (
                <div className="mt-5 flex flex-col gap-4">
                  <LocationFields
                    cityDistricts={districts.length > 0 ? districts : UB_DISTRICTS}
                    district={district}
                    onDistrictChange={setDistrict}
                    khoroo={khoroo}
                    onKhorooChange={setKhoroo}
                  />
                  <label className="flex flex-col gap-1.5">
                    <span className="text-[16px] font-semibold">Байр, орц, тоот</span>
                    <Textarea value={address} onChange={setAddress} placeholder="Жишээ: 12-р байр, 2 орц, 40 тоот" rows={2} />
                  </label>
                </div>
              )}
            </section>
          </div>

          <section className="mt-8 border-t-8 border-surface-2 pt-6 max-lg:-mx-4 max-lg:px-4 lg:sticky lg:top-6 lg:mt-0 lg:rounded-[22px] lg:border-0 lg:bg-surface lg:p-[26px]">
            <dl className="tnum m-0 flex flex-col gap-2.5 text-[16px]">
              <Sum label="Одоо авах" value={`${selectedCount} бараа`} />
              <Sum label="Барааны төлбөр" value={goodsDue > 0 ? money(goodsDue) : "Төлсөн"} ok={goodsDue <= 0} />
              {allCargo > 0 && <Sum label="Карго" value={cargoDue > 0 ? money(cargoDue) : "Төлсөн"} ok={cargoDue <= 0} />}
              {type === "PICKUP" && (order.storageFee ?? 0) > 0 && <Sum label="Агуулахын хураамж" value={money(order.storageFee)} />}
              {type === "PICKUP" && storage && storage.feePerDay > 0 && storage.fee <= 0 && storage.freeDaysLeft != null && <Sum label="Хадгалалт" value={`${storage.freeDaysLeft} хоног үнэгүй`} />}
              <div className="mt-2 flex items-baseline justify-between gap-3 border-t border-line pt-4">
                <dt className="text-[17px] font-bold">Одоо төлөх</dt>
                <dd className="m-0 text-[32px] leading-tight font-extrabold tracking-[-0.03em] text-secondary">{money(needsCargoPay ? cargoDue : 0)}</dd>
              </div>
            </dl>
            {type === "PICKUP" && cargoDue > 0 && <p className="mt-2 mb-0 text-[15px] leading-[1.5] text-ink-2">Каргогоо захиалгынхаа хуудаснаас QPay-ээр төлнө. Төлсний дараа бараагаа авна.</p>}
            <div className="mt-5 flex flex-col gap-3">
              {moved.length > 0 && <Notice tone="warn" title="Бэлдэж байгаа бараа ч энэ хаягаар очно">{moved.join(", ")}</Notice>}
              {error && <ErrorNote>{error}</ErrorNote>}
              <Button full size="lg" onClick={submit} disabled={selectedCount === 0} busyText="Хадгалж байна…">{needsCargoPay ? "Карго төлөөд баталгаажуулах" : "Баталгаажуулах"}</Button>
            </div>
          </section>
        </div>
      </div>
    </>
  );
}

/** Энэ алхам захиалгын хуудсан дотроо байдаг: буцах нь өмнөх хуудас руу биш, захиалга руу. */
const StepBar = ({ title, onBack }: { title: string; onBack: () => unknown }) => (
  <div className="flex items-center gap-1 py-2.5 pr-4 pl-2 text-[17px] font-bold text-secondary md:hidden">
    <IconButton label="Буцах" onClick={onBack} className="rounded-full! text-secondary!"><BackIcon /></IconButton>
    {title}
  </div>
);

function ItemText({ item }: { item: OrderItem }) {
  const arrived = item.arrivedQty ?? item.qty;
  const detail = [
    selectionValues(item.selections, item.size, item.color),
    arrived < item.qty ? `${item.qty}-аас ${arrived} нь ирсэн` : `${item.qty} ширхэг`,
    item.fulfilment ? ITEM_FULFILMENT_LABEL[item.fulfilment].toLowerCase() : lineCargo(item) > 0 && `карго ${money(lineCargo(item))}`,
  ].filter(Boolean).join(", ");
  return (
    <>
      <OrderThumb src={item.image} />
      <span className="min-w-0">
        <span className="block text-[17px] leading-[1.3] font-semibold wrap-break-word">{item.name}</span>
        <span className="tnum text-[15px] text-ink-2">{detail}</span>
        <span className="tnum block text-[15px] font-bold sm:hidden">{money(item.total)}</span>
      </span>
      <span className="tnum hidden text-[16px] font-bold sm:block">{money(item.total)}</span>
    </>
  );
}

const Sum = ({ label, value, ok }: { label: string; value: string; ok?: boolean }) => (
  <div className="flex items-baseline justify-between gap-3"><dt className="text-ink-2">{label}</dt><dd className={`m-0 text-right font-semibold ${ok ? "text-ok" : ""}`}>{value}</dd></div>
);
