import { adminAuth, request, type Query } from "@/lib/api/client";
import type { AdminBatch, ArrivalSmsPreview, ArrivalSmsSent, ArrivalUndone, ArrivedGood, CargoDay, CargoGoodDetail, CargoPerson, CargoReceived, CargoShipped, CargoStage, OrdersByProductRow, ReceiveLine, ShipRequest, ShipResult, SwapExpected, TransitGood, WrongColourCandidate, WrongColourPick, WrongColourPreview, WrongColourResult } from "@/types";

type Selections = Record<string, string>;
type Goods = { print: OrdersByProductRow; transit: TransitGood; arrived: ArrivedGood };
const post = { ...adminAuth, method: "POST" } as const;

/** «Ачаа». ADMIN, OWNER л орно: сервер бусдад 403. */
export const adminCargoApi = {
  cargoDays: (stage: CargoStage, query: { q?: string; good?: string; before?: string }) =>
    request<{ days: CargoDay[]; more: boolean }>("/admin/cargo/days", { ...adminAuth, query: { stage, ...query } }).then((r) => r.data),
  /** Нэг хүсэлтэд 100 хүртэл бараа. Энэ хооронд өөр шатанд орсон нь хариунд байхгүй. */
  cargoGoods: <S extends CargoStage>(stage: S, ids: readonly string[]) =>
    request<Goods[S][]>("/admin/cargo/goods", { ...adminAuth, query: { stage, ids: ids.join(",") } }).then((r) => r.data),
  cargoGood: (roundId: string) =>
    request<CargoGoodDetail>(`/admin/cargo/goods/${roundId}`, adminAuth).then((r) => r.data),

  /** `key` — нэг үйлдлийн нэг түлхүүр: дахин дарахад хоёр дахь удаа хийгдэхгүй. */
  cargoShip: (rounds: ShipRequest["rounds"], key: string) =>
    request<CargoShipped>("/admin/cargo/ship", { ...post, body: { rounds }, headers: { "Idempotency-Key": key } }).then((r) => r.data),
  undoCargoShipment: (id: string) =>
    request<{ goods: number; already: boolean }>(`/admin/cargo/shipments/${id}/undo`, post).then((r) => r.data),

  cargoReceive: (body: { lines: ReceiveLine[]; zeroOk?: boolean }, key: string) =>
    request<CargoReceived>("/admin/cargo/receive", { ...post, body, headers: { "Idempotency-Key": key } }).then((r) => r.data),
  /** `roundId` өгвөл тэр удаагийн зөвхөн тэр барааг. */
  undoCargoArrival: (body: { groupId: string; roundId?: string }) =>
    request<ArrivalUndone>("/admin/cargo/arrivals/undo", { ...post, body }).then((r) => r.data),

  cargoPeople: () => request<CargoPerson[]>("/admin/cargo/people", adminAuth).then((r) => r.data),
  /** Сонгосон ирэлтүүдийн бараагаа аваагүй хүмүүс. */
  cargoPeopleOf: (arrivals: string[]) =>
    request<string[]>("/admin/cargo/people/of", { ...post, body: { arrivals }, onlyAsks: true }).then((r) => r.data),
  previewCargoSms: (body: { customerIds: string[]; resend?: boolean }) =>
    request<ArrivalSmsPreview>("/admin/cargo/sms/preview", { ...post, body, onlyAsks: true }).then((r) => r.data),
  sendCargoSms: (body: { customerIds: string[]; orderIds: string[]; resend?: boolean; previewToken: string; sendKey: string }) =>
    request<ArrivalSmsSent>("/admin/cargo/sms", { ...post, body }).then((r) => r.data),

  /** Мөрийн «…» дотор: нийт ирсэн тоог засах, гэмтэл, зөрүүний тэмдэглэл. `seen` — дэлгэц дээр харсан тоо, өөрчлөгдсөн бол 409. */
  registerBatchArrivals: (batchId: string, body: {
    lines: { roundId: string; selections: Selections; arrivedQty: number }[];
    seen: { roundId: string; selections: Selections; arrivedQty: number }[];
    reason?: string;
    notes?: { roundId: string; selections: Selections; kind: "DAMAGED" | "SHORT" | "EXCESS"; qty: number; note: string }[];
  }) =>
    request<{ allocated: number; released: number }>(`/admin/batches/${batchId}/arrivals`, { ...post, body }).then((r) => r.data),
  /** Нэгж карго үнэ, сонголт бүрээр. Каргогоо төлөөгүй хүнд л үйлчилнэ: `changed` нь өөрчлөгдсөн, `kept` нь хуучнаараа үлдсэн хүний тоо. */
  saveBatchCargoFees: (batchId: string, items: { roundId: string; cargoFee: number; seen?: number; variants?: { selections: Selections; cargoFee: number; seen?: number }[] }[]) =>
    request<{ changed: number; kept: number; qrLeft: number }>(`/admin/batches/${batchId}/cargo-fees`, { ...post, body: { items } }).then((r) => r.data),

  /** Дутуу сонголтыг хүлээж байгаа захиалгууд. */
  wrongColourCandidates: (batchId: string, body: { roundId: string; selections: Selections }) =>
    request<WrongColourCandidate[]>(`/admin/batches/${batchId}/wrong-colour/candidates`, { ...post, body, onlyAsks: true }).then((r) => r.data),
  previewWrongColour: (batchId: string, body: { roundId: string; selections: Selections; to: Selections; picks: WrongColourPick[] }) =>
    request<WrongColourPreview>(`/admin/batches/${batchId}/wrong-colour/preview`, { ...post, body, onlyAsks: true }).then((r) => r.data),
  /** Захиалга бүр тусдаа: болоогүй нь шалтгаантайгаа буцна. */
  saveWrongColour: (batchId: string, body: { roundId: string; selections: Selections; to: Selections; note?: string; picks: (WrongColourPick & { expected: SwapExpected })[] }, key: string) =>
    request<WrongColourResult>(`/admin/batches/${batchId}/wrong-colour`, { ...post, headers: { "Idempotency-Key": key }, body }).then((r) => r.data),

  /** «Бараагаар»-ын «Замд болгох» маягт: шинэ эсвэл байгаа ачаанд. */
  batches: (query?: Query) => request<AdminBatch[]>("/admin/batches", { ...adminAuth, query }),
  shipRounds: (body: ShipRequest, key: string) =>
    request<ShipResult>("/admin/batches/ship", { ...post, body, headers: { "Idempotency-Key": key } }).then((r) => r.data),
  undoShipment: (id: string) =>
    request<{ rounds: number }>(`/admin/batches/shipments/${id}/undo`, post).then((r) => r.data),
};
