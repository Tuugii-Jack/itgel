import { useState } from "react";
import { ApiError, leasingApi } from "@/lib/api";
import { useToast } from "@/lib/toast";
import { useKeyed } from "@/lib/useKeyed";
import { restoredQpay } from "../selection";
import type { SettlementInvoice } from "../types";
import { useOneAction, useSettlementLists, useSettlementPicks, type SettlementSource } from "../useSettlements";

const LEASING: SettlementSource = {
  summary: (key) => leasingApi.itgelSummary(JSON.parse(key)),
  pending: (key) => leasingApi.itgelPending(JSON.parse(key).ownerAdminId),
  lines: (key, cursor) => leasingApi.itgelSettlements({ ...JSON.parse(key), remaining: "1", cursor }),
  history: (key, cursor) => leasingApi.itgelPayments({ ...JSON.parse(key), cursor }),
  operators: () => leasingApi.itgelOperators(),
};
const fetchOptions = () => leasingApi.itgelPaymentOptions();

/** Хариу тасарсан, эсвэл төлөв нь өөрчлөгдсөн: нэхэмжлэл үүссэн, төлөгдсөн байж болох тул жагсаалтаа дахин уншина. */
export const outcomeUnknown = (error: unknown) => error instanceof ApiError && (error.status === 0 || error.status === 404 || error.status === 409 || error.status >= 500);
export const reasonOf = (error: unknown, fallback: string) => (error instanceof ApiError ? error.message : fallback);

export type OpenInvoice = { id: string; amount: number | null; invoice: SettlementInvoice | null };
type PayRequest = { settlementIds: string[]; amount?: number; allocations?: { settlementId: string; amount: number }[] };

/** Итгэлд төлөх тооцоо, лизингийн талаас. OWNER эхлээд хариуцагчаа сонгоно: өөр эзний өрийг нэг төлбөрт нийлүүлэхгүй. */
export function useItgel(canPay: boolean, isOwner: boolean) {
  const toast = useToast();
  const lists = useSettlementLists(LEASING, isOwner);
  const { owner, pending } = lists;
  const options = useKeyed(canPay ? "options" : null, fetchOptions);
  const mayPay = canPay && (!isOwner || owner !== "");
  const picks = useSettlementPicks(lists.scope, lists.lines, mayPay);
  const { once, busy } = useOneAction(lists.reload, outcomeUnknown);

  // Сая үүсгэсэн, эсвэл сонгож нээсэн нэхэмжлэл. Өөр хариуцагчийнх дэлгэцэд үлдэхгүй.
  const [opened, setOpened] = useState<{ owner: string; id: string; invoice: SettlementInvoice | null } | null>(null);
  const mine = opened?.owner === owner ? opened : null;
  const activeId = mayPay ? mine?.id ?? restoredQpay(pending.data ?? [], isOwner ? owner : undefined)?.id ?? null : null;
  const found = pending.data?.find((payment) => payment.id === activeId);
  const invoice = mine?.invoice ?? found?.invoice ?? null;
  const active: OpenInvoice | null = activeId === null ? null : { id: activeId, amount: invoice?.amount ?? found?.amount ?? null, invoice };
  /** Энэ хуудсанд төлбөр үүсгэсэн, эсвэл нэхэмжлэл сонгож нээсэн: нээлттэй нэхэмжлэл рүү нь гүйлгэнэ. */
  const [acted, setActed] = useState(false);
  const forget = (id: string) => setOpened((current) => (current?.id === id ? null : current));

  /** Үйлдэл амжилтгүй болсон ч шинэчилсэн жагсаалтад нэхэмжлэл нь алга: товчнууд нь хаагдсан тул шалтгааныг нь хуудас өөрөө хэлнэ. */
  const [failure, setFailure] = useState<{ owner: string; id: string; message: string } | null>(null);
  const closedNote = failure?.owner === owner && pending.data && !pending.data.some((payment) => payment.id === failure.id) ? failure.message : null;

  const settled = (id: string, status: string) => {
    forget(id);
    if (status === "CONFIRMED") toast.success("Итгэлд төлөгдлөө.");
    else toast.error("Энэ нэхэмжлэл цуцлагдсан байна.");
  };
  /** QR үүсгэнэ. Ижил тооцоонд нээлттэй нэхэмжлэл байвал сервер түүнийг буцаана. */
  const pay = (request: PayRequest) => once(async () => {
    setFailure(null);
    setActed(true);
    const result = await leasingApi.itgelPay({ settlementIds: request.settlementIds, method: "QPAY", amount: request.amount, allocations: request.allocations, ownerAdminId: owner || undefined });
    picks.clear();
    if (result.payment.status !== "PENDING") return settled(result.payment.id, result.payment.status);
    setOpened({ owner, id: result.payment.id, invoice: result.invoice });
    if (result.invoice && result.resumed) toast.success("Өмнө үүсгэсэн нэхэмжлэлийг нээлээ.");
  });
  /** Одоо байгаа нэхэмжлэлийн үйлдэл. Тодорхойгүй алдааны дараа сервер дээрх байдлыг нь харуулна. */
  const onInvoice = (id: string, action: () => Promise<unknown>) => once(async () => {
    setFailure(null);
    try {
      await action();
    } catch (error) {
      setFailure({ owner, id, message: reasonOf(error, "Үйлдэл амжилтгүй боллоо.") });
      if (outcomeUnknown(error)) forget(id);
      throw error;
    }
  });
  /** Төлбөр ороогүй бол `false`. */
  const verify = async (id: string) => {
    let paid = true;
    await onInvoice(id, async () => {
      const { status } = await leasingApi.itgelVerify(id);
      paid = status !== "PENDING";
      if (paid) settled(id, status);
    });
    return paid;
  };
  /** QR-ыг дахин авна, шинээр үүсгэхгүй. Одоо ч ирээгүй бол `false`. */
  const resume = async (id: string) => {
    let ready = true;
    await onInvoice(id, async () => {
      const result = await leasingApi.itgelResume(id);
      if (result.payment.status !== "PENDING") return settled(id, result.payment.status);
      ready = result.invoice !== null;
      setOpened({ owner, id, invoice: result.invoice });
    });
    return ready;
  };
  const cancel = (id: string) => onInvoice(id, async () => {
    await leasingApi.itgelCancel(id);
    forget(id);
    toast.success("Цуцаллаа.");
  });
  const preview = (request: { settlementIds: string[]; amount: number }) => leasingApi.itgelPreview({ ...request, ownerAdminId: owner || undefined });

  return {
    ...lists, ...picks, busy, mayPay, active, acted, closedNote, pay, preview, verify, resume, cancel,
    openInvoice: (id: string) => { setActed(true); setOpened({ owner, id, invoice: null }); },
    /** Серверийн хариу ирээгүй бол хаахгүй: төлөх үед өөрөө хэлнэ. */
    qpayOff: options.data?.qpayReady === false,
  };
}
export type ItgelPage = ReturnType<typeof useItgel>;
