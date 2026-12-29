import type { ReactNode } from "react";
import { LinkButton, ProgressStrip } from "@/components/ui";
import { DELIVERY_BUSY, DELIVERY_STEPS, DELIVERY_TERMS } from "@/lib/delivery";
import { money } from "@/lib/format";
import { orderAccruesStorage, orderHasPickup } from "@/lib/fulfilment";
import type { OrderDelivery, PublicOrder, Store } from "@/types";

const Box = ({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) => (
  <section className="rounded-[18px] bg-surface p-5 text-[16px] leading-[1.5]">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <h2 className="m-0 text-[18px] leading-tight font-bold text-secondary">{title}</h2>
      {right}
    </div>
    <div className="tnum mt-2 flex flex-col gap-1 text-ink-2">{children}</div>
  </section>
);

const Change = ({ onClick }: { onClick: () => void }) => <LinkButton onClick={onClick} className="-my-2.5 min-h-11 text-[16px]">Авах аргаа солих</LinkButton>;

/** Хүргэлтийн явц: жолоочид өгснөөс хойш сонгосон бараа тусдаа гарна. Өдөр, цаг амлахгүй. */
export function DeliveryInfo({ order, busy, onChange }: { order: PublicOrder; busy?: boolean; onChange?: () => void }) {
  const delivery = order.delivery!;
  // Өмнө хүргэгдсэн захиалгад алхмын бүртгэл байхгүй.
  const rows: Pick<OrderDelivery, "id" | "stage" | "courierName" | "district" | "khoroo" | "addressText" | "items">[] = order.deliveries?.length ? order.deliveries : [{
    ...delivery, id: "one", stage: delivery.status === "DELIVERED" ? "received" : "chosen",
    items: order.items.filter((item) => !item.cancelled && item.fulfilment === "DELIVERY").map((item) => ({ name: item.name, qty: item.qty })),
  }];
  const open = rows.some((row) => row.stage !== "received"), cargo = order.unpaidCargoFee ?? 0;
  return (
    <Box title={orderHasPickup(order) ? "Зарим бараа хүргэлтээр очно" : "Хүргэлт"} right={onChange && <Change onClick={onChange} />}>
      {rows.map((row, i) => (
        <div key={row.id} className={`flex flex-col gap-1 ${i > 0 ? "mt-3 border-t border-line pt-4" : ""}`}>
          <div className="mb-1.5"><ProgressStrip label="Хүргэлтийн явц" steps={DELIVERY_STEPS} current={["chosen", "given", "received"].indexOf(row.stage)} /></div>
          {row.items.length > 0 && <div className="font-semibold text-ink">{row.items.map((item) => (item.qty > 1 ? `${item.name}, ${item.qty} ширхэг` : item.name)).join(", ")}</div>}
          <div>{[row.district, row.khoroo, row.addressText].filter(Boolean).join(", ")}</div>
          {row.stage !== "chosen" && row.courierName && <div>Жолооч: {row.courierName}</div>}
        </div>
      ))}
      {open && <div className="mt-2">{DELIVERY_TERMS}</div>}
      {open && busy && <div className="font-semibold text-warn">{DELIVERY_BUSY}</div>}
      <div>Хүргэлтийн мөнгийг хүргэлтийн компани авна.</div>
      {cargo > 0 && order.dueAmount > 0 && <div className="font-semibold text-warn">Карго {money(cargo)}-ийг QPay-ээр төлнө үү.</div>}
    </Box>
  );
}

export function PickupInfo({ order, store, onChange }: { order: PublicOrder; store: Store | null; onChange?: () => void }) {
  if (!orderHasPickup(order) || order.status === "HANDED_OVER" || order.status === "CANCELLED") return null;
  return (
    <Box title={order.delivery ? "Зарим бараагаа өөрөө авна" : "Дэлгүүрээс өөрөө авна"} right={onChange && <Change onClick={onChange} />}>
      <div className="font-semibold text-ink">Утасны дугаар, нэрээ хэлнэ.</div>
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
