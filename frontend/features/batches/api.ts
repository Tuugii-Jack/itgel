import { adminAuth, request, type Query } from "@/lib/api/client";
import type {
  AdminBatch,
  AdminBatchDetail,
  ArrivalPreview,
  ArrivalSmsPreview,
  BatchAuditRow,
  BatchProduct,
  BatchStage,
  BatchSummary,
  ShipRequest,
  ShipResult,
  SwapExpected,
  WrongColourCandidate,
  WrongColourPick,
  WrongColourPreview,
  WrongColourResult,
} from "@/types";

export const adminBatchesApi = {
  batches: (query?: Query) =>
    request<AdminBatch[]>("/admin/batches", { ...adminAuth, query }),

  batch: (id: string, query?: Query) =>
    request<AdminBatchDetail>(`/admin/batches/${id}`, { ...adminAuth, query }).then(
      (r) => r.data,
    ),

  /** «Замд болгох»: шинэ эсвэл байгаа ачаанд. `key` — нэг маягтын нэг түлхүүр: дахин дарахад хоёр дахь багц үүсэхгүй. */
  shipRounds: (body: ShipRequest, key: string) =>
    request<ShipResult>("/admin/batches/ship", { ...adminAuth, method: "POST", body, headers: { "Idempotency-Key": key } }).then((r) => r.data),
  undoShipment: (id: string) =>
    request<{ rounds: number; batchRemoved: boolean; already: boolean }>(`/admin/batches/shipments/${id}/undo`, { ...adminAuth, method: "POST" }).then((r) => r.data),

  createBatch: (body: {
    name: string;
    cargoRef?: string | null;
    deadline?: string | null;
    orderIds?: string[];
    weightKg?: number;
    etaFrom?: string;
    etaTo?: string;
  }) =>
    request<AdminBatch>("/admin/batches", {
      ...adminAuth,
      method: "POST",
      body,
    }).then((r) => r.data),

  updateBatch: (
    id: string,
    body: Partial<{
      name: string;
      cargoRef: string | null;
      deadline: string | null;
      weightKg: number | null;
      etaFrom: string | null;
      etaTo: string | null;
    }>,
  ) =>
    request<BatchSummary>(`/admin/batches/${id}`, {
      ...adminAuth,
      method: "PATCH",
      body,
    }).then((r) => r.data),

  /** `from` — дэлгэц дээр харсан шат: өөрчлөгдсөн бол сервер хоёр дахь алхам хийхгүй, 409. */
  advanceBatch: (id: string, from: BatchStage) =>
    request<AdminBatch & { ordersMoved: number }>(
      `/admin/batches/${id}/advance`,
      {
        ...adminAuth,
        method: "POST",
        body: { from },
      },
    ).then((r) => r.data),

  previewBatchArrivalSms: (
    batchId: string,
    body?: { commonText?: string; overrides?: { orderId: string; text: string }[] },
  ) =>
    request<ArrivalSmsPreview>(
      body
        ? `/admin/batches/${batchId}/arrival-sms/preview`
        : `/admin/batches/${batchId}/arrival-sms/preview`,
      body ? { ...adminAuth, method: "POST", body } : adminAuth,
    ).then((r) => r.data),

  sendBatchArrivalSms: (
    batchId: string,
    body?: {
      /** Нэг хүнд: түүний аль нэг захиалга. */
      orderId?: string;
      /** `recipients[].orderId`: нэг мөр нэг хүн. */
      orderIds?: string[];
      resend?: boolean;
      previewToken?: string;
      sendKey: string;
      commonText?: string;
      overrides?: { orderId: string; text: string }[];
    },
  ) =>
    request<{
      sent: number;
      skipped: number;
      pending?: number;
      delivered?: number;
      unknown?: number;
      unsent?: number;
      /** Энэ хүсэлтээр хасагдсан дүн, ₮. Үнэ нь мэдэгдэхгүй бол null. */
      spent?: number | null;
      /** Үйлчилгээ зогссон шалтгаан. Үлдсэнийг илгээхгүй. */
      stopped?: string | null;
      failed: { orderId: string; name: string | null; phone: string | null; error: string }[];
    }>(`/admin/batches/${batchId}/arrival-sms`, {
      ...adminAuth,
      method: "POST",
      body: body ?? {},
    }).then((r) => r.data),

  previewBatchArrivals: (
    batchId: string,
    lines: {
      roundId: string;
      selections: Record<string, string>;
      addQty: number;
    }[],
  ) =>
    request<ArrivalPreview>(`/admin/batches/${batchId}/arrivals/preview`, {
      ...adminAuth,
      method: "POST",
      body: { lines },
    }).then((r) => r.data),

  /** Дутуу сонголтыг хүлээж байгаа захиалгууд. */
  wrongColourCandidates: (batchId: string, body: { roundId: string; selections: Record<string, string> }) =>
    request<WrongColourCandidate[]>(`/admin/batches/${batchId}/wrong-colour/candidates`, { ...adminAuth, method: "POST", body, onlyAsks: true }).then((r) => r.data),
  previewWrongColour: (batchId: string, body: { roundId: string; selections: Record<string, string>; to: Record<string, string>; picks: WrongColourPick[] }) =>
    request<WrongColourPreview>(`/admin/batches/${batchId}/wrong-colour/preview`, { ...adminAuth, method: "POST", body, onlyAsks: true }).then((r) => r.data),
  /** Захиалга бүр тусдаа: болоогүй нь шалтгаантайгаа буцна. */
  saveWrongColour: (batchId: string, body: { roundId: string; selections: Record<string, string>; to: Record<string, string>; note?: string; picks: (WrongColourPick & { expected: SwapExpected })[] }, idempotencyKey: string) =>
    request<WrongColourResult>(`/admin/batches/${batchId}/wrong-colour`, { ...adminAuth, method: "POST", headers: { "Idempotency-Key": idempotencyKey }, body }).then((r) => r.data),

  /** Сонголт бүрийн ирсэн нийт тоог тавина, эсвэл энэ удаагийн addQty-г батална. */
  registerBatchArrivals: (
    batchId: string,
    body: {
      lines: {
        roundId: string;
        selections: Record<string, string>;
        arrivedQty?: number;
        addQty?: number;
      }[];
      expected?: { roundId: string; selections: Record<string, string>; arrivedQty: number }[];
      /** Засвар: дэлгэц дээр харсан нийт тоо. Өөрчлөгдсөн бол 409. */
      seen?: { roundId: string; selections: Record<string, string>; arrivedQty: number }[];
      reason?: string;
      notes?: {
        roundId: string;
        selections: Record<string, string>;
        kind: "DAMAGED" | "SHORT" | "EXCESS";
        qty: number;
        note: string;
      }[];
    },
  ) =>
    request<{
      allocated: number;
      released: number;
      unused: number;
      ordersArrived: number;
      ordersReverted: number;
    }>(`/admin/batches/${batchId}/arrivals`, {
      ...adminAuth,
      method: "POST",
      body,
    }).then((r) => r.data),

  batchAudit: (batchId: string) =>
    request<BatchAuditRow[]>(`/admin/batches/${batchId}/audit`, adminAuth).then((r) => r.data),

  revertBatchStage: (id: string, from: BatchStage) =>
    request<AdminBatch & { ordersMoved: number }>(
      `/admin/batches/${id}/stage/revert`,
      {
        ...adminAuth,
        method: "POST",
        body: { from },
      },
    ).then((r) => r.data),

  updateBatchOrders: (
    id: string,
    body: { add?: string[]; remove?: string[] },
  ) =>
    request<{ added: number; removed: number }>(`/admin/batches/${id}/orders`, {
      ...adminAuth,
      method: "POST",
      body,
    }).then((r) => r.data),

  /** Нэгж карго үнэ, сонголт бүрээр. Каргогоо төлөөгүй хүнд л үйлчилнэ: `changed` нь өөрчлөгдсөн, `kept` нь хуучнаараа үлдсэн хүний тоо. */
  saveBatchCargoFees: (
    batchId: string,
    items: {
      roundId: string;
      cargoFee: number;
      seen?: number;
      variants?: { selections: Record<string, string>; cargoFee: number; seen?: number }[];
    }[],
  ) =>
    request<{ saved: number; ordersUpdated: number; changed: number; kept: number; qrLeft: number }>(
      `/admin/batches/${batchId}/cargo-fees`,
      { ...adminAuth, method: "POST", body: { items } },
    ).then((r) => r.data),

  omitBatchOrder: (batchId: string, orderId: string) =>
    request<{ omitted: boolean }>(
      `/admin/batches/${batchId}/orders/${orderId}/omit`,
      {
        ...adminAuth,
        method: "POST",
      },
    ).then((r) => r.data),

  reinstateBatchOrder: (batchId: string, orderId: string) =>
    request<{ reinstated: boolean }>(
      `/admin/batches/${batchId}/orders/${orderId}/reinstate`,
      {
        ...adminAuth,
        method: "POST",
      },
    ).then((r) => r.data),

  /** Багцад нэмэх боломжтой хаагдсан гаргалтын сарууд. */
  batchEligibleMonths: () =>
    request<{ year: number; month: number; key: string; count: number }[]>(
      "/admin/batches/eligible-months",
      adminAuth,
    ).then((r) => r.data),

  /** Тухайн сарын хаагдсан, багцгүй гаргалт. */
  batchEligibleRounds: (year: number, month: number) =>
    request<BatchProduct[]>("/admin/batches/eligible-rounds", {
      ...adminAuth,
      query: { year, month },
    }).then((r) => r.data),

  /** Хаагдсан гаргалтыг багцад холбоно. */
  addBatchProduct: (
    batchId: string,
    body: { roundId?: string; roundIds?: string[] },
  ) =>
    request<BatchProduct | BatchProduct[]>(
      `/admin/batches/${batchId}/products`,
      {
        ...adminAuth,
        method: "POST",
        body,
      },
    ).then((r) => r.data),

  /** Багцаас бараа салгах — захиалгатай бол зөвхөн unlink. */
  removeBatchProduct: (batchId: string, roundId: string) =>
    request<{ removed: boolean; unlinked?: boolean }>(
      `/admin/batches/${batchId}/products/${roundId}`,
      {
        ...adminAuth,
        method: "DELETE",
      },
    ).then((r) => r.data),
};
