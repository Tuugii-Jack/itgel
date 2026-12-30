import { adminAuth, request, type Query } from "@/lib/api/client";
import type { AdminDelivery, CourierBoard, CourierPlan, DeliveryHistory, DeliveryStage, StageDelivery, StageMeta, StageResult } from "@/types";

/** Хүргэгч солигдсоны дараах мөрийн төлөв. */
export type DeliveryCourier = Pick<AdminDelivery, "courierId" | "courierName" | "courierManual" | "status">;
/** `district`, `khoroo`, `addressText` — хэвлэсэн хаяг: хооронд нь солигдсон бол сервер өгөхгүй. */
export type GiveDelivery = { id: string; courierId: string | null; district: string; khoroo: string | null; addressText: string | null; items: { itemId: string; qty: number }[] };
type AreaChange = { places: string[] } | { leaving: true };

export const adminDeliveriesApi = {
  /** Бүх хуудсыг нь: дутуу жагсаалтыг хэвлэвэл хүргэлт мартагдана. */
  deliveries: async (query: Query): Promise<AdminDelivery[]> => {
    const first = await request<AdminDelivery[]>("/admin/deliveries", { ...adminAuth, query });
    const rows = new Map(first.data.map((row) => [row.id, row]));
    for (let page = 2; page <= (first.meta?.pages ?? 1); page += 1) {
      for (const row of (await request<AdminDelivery[]>("/admin/deliveries", { ...adminAuth, query: { ...query, page } })).data) rows.set(row.id, row);
    }
    return [...rows.values()];
  },

  deliveryHistory: (year: number, month: number) =>
    request<DeliveryHistory>("/admin/deliveries/history", {
      ...adminAuth,
      query: { year, month },
    }).then((r) => r.data),

  deliveryStage: (stage: DeliveryStage, page = 1) =>
    request<StageDelivery[]>("/admin/deliveries/board", { ...adminAuth, query: { stage, page: page > 1 ? page : undefined } }).then((r) => ({ rows: r.data, ...(r.meta as unknown as StageMeta) })),
  /** `key` — нэг «Тийм»: дахин илгээхэд хоёр дахь удаа өгөхгүй. */
  giveDeliveries: (deliveries: GiveDelivery[], key: string) =>
    request<StageResult>("/admin/deliveries/give", { ...adminAuth, method: "POST", headers: { "Idempotency-Key": key }, body: { deliveries } }).then((r) => r.data),
  markDelivered: (ids: string[]) => request<StageResult>("/admin/deliveries/delivered", { ...adminAuth, method: "POST", body: { ids } }).then((r) => r.data),
  returnDelivery: (id: string) => request<{ returned: true }>(`/admin/deliveries/trips/${id}/returned`, { ...adminAuth, method: "POST" }).then((r) => r.data),
  setDeliveryBusy: (busy: boolean) => request<{ busy: boolean }>("/admin/deliveries/busy", { ...adminAuth, method: "PATCH", body: { busy } }).then((r) => r.data),

  /** `courierId: null` — дүүргийнх нь хүргэгчид буцаана. */
  updateDelivery: (id: string, body: { courierId?: string | null; status?: string }) =>
    request<DeliveryCourier>(`/admin/deliveries/${id}`, {
      ...adminAuth,
      method: "PATCH",
      body,
    }).then((r) => r.data),

  couriers: () => request<CourierBoard>("/admin/couriers", adminAuth).then((r) => r.data),
  createCourier: (body: { name: string; phone: string }) =>
    request<{ id: string }>("/admin/couriers", { ...adminAuth, method: "POST", body }).then((r) => r.data),
  /** `isActive: false` — `expected`: дэлгэцэнд харуулсан, шилжих хүргэлтийн тоо. */
  updateCourier: (id: string, body: { name?: string; phone?: string; isActive?: boolean; expected?: number }) =>
    request<{ id: string }>(`/admin/couriers/${id}`, { ...adminAuth, method: "PATCH", body }).then((r) => r.data),
  /** Юу ч өөрчлөхгүй: хэдэн хүргэлт шилжихийг хэлнэ. */
  previewCourier: (id: string, body: AreaChange) =>
    request<CourierPlan>(`/admin/couriers/${id}/preview`, { ...adminAuth, method: "POST", body, onlyAsks: true }).then((r) => r.data),
  setCourierAreas: (id: string, places: string[], expected: number) =>
    request<{ ok: true }>(`/admin/couriers/${id}/areas`, { ...adminAuth, method: "PATCH", body: { places, expected } }).then((r) => r.data),
};
