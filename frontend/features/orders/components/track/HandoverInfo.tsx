import type { ReactNode } from "react";
import { Badge } from "@/components/ui";
import { money } from "@/lib/format";
import { orderAccruesStorage, orderHasPickup } from "@/lib/fulfilment";
import type { PublicOrder, Store } from "@/types";

const Box = ({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) => (
  <section className="rounded-[18px] bg-surface p-5 text-[16px] leading-[1.5]">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h2 className="m-0 text-[18px] leading-tight font-bold text-secondary">{title}</h2>
      {right}
    </div>
    <div className="tnum mt-2 flex flex-col gap-1 text-ink-2">{children}</div>
  </section>
);

export function DeliveryInfo({ order }: { order: PublicOrder }) {
  const delivery = order.delivery!;
  const names = order.items.filter((item) => !item.cancelled && item.fulfilment === "DELIVERY").map((item) => item.name);
  const done = delivery.status === "DELIVERED";
  const cargo = order.unpaidCargoFee ?? 0;
  return (
    <Box title={orderHasPickup(order) ? "Зарим бараа хүргэлтээр очно" : "Хүргэлт"} right={<Badge tone={done ? "ok" : "info"}>{done ? "Хүргэсэн" : "Товлосон"}</Badge>}>
      {names.length > 0 && <div>{names.join(", ")}</div>}
      <div>{[delivery.district, delivery.khoroo, delivery.addressText].filter(Boolean).join(", ")}</div>
      <div>Жолооч: {delivery.courierName ?? "хараахан томилоогүй"}</div>
      <div>Хүргэлтийн мөнгийг хүргэлтийн компани авна.</div>
      {cargo > 0 && order.dueAmount > 0 && <div className="font-semibold text-warn">Карго {money(cargo)}-ийг QPay-ээр төлнө үү.</div>}
    </Box>
  );
}

export function PickupInfo({ order, store }: { order: PublicOrder; store: Store | null }) {
  if (!orderHasPickup(order) || order.status === "HANDED_OVER" || order.status === "CANCELLED") return null;
  return (
    <Box title={order.delivery ? "Зарим бараагаа өөрөө авна" : "Дэлгүүрээс өөрөө авна"}>
      <div>Захиалгын кодоо үзүүлнэ: <strong className="text-ink">{order.code}</strong></div>
      {store && <div>{store.address}</div>}
      {store && <div>{store.workHours}</div>}
    </Box>
  );
}

/** Агуулахын хадгалалт. Хүргэлтээр авна гэснээс хойш харагдахгүй. */
export function StorageNote({ order }: { order: PublicOrder }) {
  const storage = order.storage;
  if (!storage || storage.feePerDay <= 0 || !orderAccruesStorage(order)) return null;
  const perDay = `аваагүй ширхэг бүрд өдөрт ${money(storage.feePerDay)}`;
  if (storage.fee > 0) {
    return (
      <section className="rounded-[18px] border border-warn-bd bg-warn-bg p-5 text-warn">
        <h2 className="m-0 text-[18px] leading-tight font-bold">Агуулахын хураамж {money(storage.fee)}</h2>
        <p className="tnum mt-2 mb-0 text-[16px] leading-[1.5]">Үнэгүй {storage.freeDays} хоног дууссан, {perDay} нэмэгдэж байна. Бараагаа авахаасаа өмнө төлнө. Хэсэгчлэн авахад үнэгүй хугацаа дахин эхлэхгүй.</p>
      </section>
    );
  }
  return (
    <Box title={storage.freeDaysLeft != null ? `${storage.freeDaysLeft} хоног үнэгүй хадгална` : `${storage.freeDays} хоног үнэгүй хадгална`}>
      <div>Бүх бараа ирсэн өдрөөс {storage.freeDays} хоног үнэгүй. Дараа нь {perDay}. Хэсэгчлэн авахад үнэгүй хугацаа дахин эхлэхгүй.</div>
    </Box>
  );
}
