"use client";

import { deferEffect } from "@/lib/deferEffect";
import { useOnKeyChange } from "@/lib/syncKey";
import { useCallback, useEffect, useRef, useState } from "react";
import { ORDER_STATUS_LABEL } from "@/components/admin/shared";
import { adminApi, ApiError, leasingApi } from "@/lib/api";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
import { downloadOrdersExcel, printOrders, type OrderExportSelection } from "@/lib/printing/orderExport";
import { hasCustomizedSms, markCustomizedSms, smsTextsEqual } from "@/lib/smsEditOnce";
import { smsStatusLabel } from "@/lib/smsStatus";
import { useToast } from "@/lib/toast";
import type {
  AdminOrderDetail,
  AdminOrderQpay,
  OrderStatus,
  PaymentLedger,
} from "@/types";

export type OrderWorkspaceApi = {
  order: typeof adminApi.order;
  ledger: typeof adminApi.ledger;
  orderQpay: typeof adminApi.orderQpay;
  setOrderStatus: typeof adminApi.setOrderStatus;
  revertOrderStatus: typeof adminApi.revertOrderStatus;
  cancelOrderItem: typeof adminApi.cancelOrderItem;
  recordPayment: typeof adminApi.recordPayment;
  recordRefund: typeof adminApi.recordRefund;
  checkOrderQpay: typeof adminApi.checkOrderQpay;
  orderQpayPayments: typeof adminApi.orderQpayPayments;
  cancelOrderQpayInvoice: typeof adminApi.cancelOrderQpayInvoice;
  cancelOrderQpayPayment: typeof adminApi.cancelOrderQpayPayment;
  refundOrderQpayPayment: typeof adminApi.refundOrderQpayPayment;
};

/** Цуцлах гэтэл QPay төлбөр орсон байсан — сервер бүртгэсэн тул дэвтрийг дахин ачаална. */
function paidWhileCancelling(error: unknown): boolean {
  return error instanceof ApiError && (error.details as { code?: string } | undefined)?.code === "CANCEL_ORDER_PAID";
}

const messageOf = (error: unknown, fallback = "Гүйцэтгэж чадсангүй."): string => (error instanceof ApiError ? error.message : fallback);

export function useOrderDetail({
  orderId,
  onChanged,
  api,
  canWrite: canWriteProp,
  workspace: workspaceProp,
}: {
  orderId: string;
  onChanged: () => void;
  api: OrderWorkspaceApi;
  canWrite?: boolean;
  workspace?: "shop" | "leasing";
}) {
  const loadGen = useRef(0);
  const [order, setOrder] = useState<AdminOrderDetail | null>(null);
  const [ledger, setLedger] = useState<PaymentLedger | null>(null);
  const [qpay, setQpay] = useState<AdminOrderQpay | null>(null);
  const [qpayLoading, setQpayLoading] = useState(true);
  const [loading, setLoading] = useState(true);
  /** Аль үйлдэл явж байгааг заана — зөвхөн тухайн товч spinner-тэй харагдана. */
  const [busyKey, setBusyKey] = useState<string | null>(null);
  /** Захиалга ачаалсангүй. */
  const [error, setError] = useState<string | null>(null);
  /** Аль үйлдэл яагаад болоогүй: шалтгаан нь дарсан товчныхоо дэргэд гарна. */
  const [failure, setFailure] = useState<{ key: string; message: string } | null>(null);
  const toast = useToast();
  const { user } = useAdminSession();
  const workspace = workspaceProp ?? "shop";
  const canWrite = canWriteProp ?? isFullAdmin(user?.role);
  const leasingPortal = workspace === "leasing";
  /** Зөвхөн лизингээр авсан захиалга — QPay захиалгад төлбөр бүртгэх хэвээр. */
  const leasingOrder = order?.isLeasing === true;
  const lockShopPayments = !leasingPortal && leasingOrder;
  const mixedLegacyLocked = order?.mixedOwnership === true && user?.role !== "OWNER";
  const canWritePayments = canWrite && !lockShopPayments && !mixedLegacyLocked;
  const canWriteStatus = canWrite && (!leasingPortal || order?.isResale === true) && !mixedLegacyLocked;
  const canCancelItems = canWrite && !leasingPortal && !lockShopPayments;
  const busy = busyKey !== null;
  /** Төлбөр дутуу гэж 409 өгсөн үед force-оор давах саналыг харуулна. */
  const [shortfall, setShortfall] = useState<{ status: OrderStatus; missing: number } | null>(
    null,
  );
  const [exportOpen, setExportOpen] = useState<"print" | "excel" | null>(null);
  const [exportBusy, setExportBusy] = useState(false);
  const [smsOpen, setSmsOpen] = useState(false);
  const [smsDefault, setSmsDefault] = useState("");
  const [smsToken, setSmsToken] = useState<string | null>(null);
  const [smsTick, setSmsTick] = useState(0);
  /** Нэг нээлтийн ижил бичвэрт нэг түлхүүр: хариу нь тасарсны дараа дахин дарахад хоёр SMS явахгүй. */
  const [smsAttempts, setSmsAttempts] = useState(() => orderAttempts());
  /** Буцаалтын хүсэлтэд давхардлын түлхүүр байхгүй: хариу нь тасарсан бол тэр үеийн буцаасан дүнг санаж, дахин явуулахаас өмнө тулгана. */
  const lostRefund = useRef<number | null>(null);

  const load = useCallback(async (background = false) => {
    const gen = ++loadGen.current;
    if (!background) setLoading(true);
    setError(null);
    // Дахин ачаалахад дэлгэц дээрх нь үлдэнэ: анивчихгүй, бичиж байсан маягт арилахгүй.
    if (!background) setQpay(null);
    setQpayLoading(true);
    // Invoice metadata must not block the order and its authoritative ledger.
    void api.orderQpay(orderId).then((value) => {
      if (gen === loadGen.current) setQpay(value);
    }).catch(() => undefined).finally(() => {
      if (gen === loadGen.current) setQpayLoading(false);
    });
    try {
      const [o, l] = await Promise.all([
        api.order(orderId),
        api.ledger(orderId),
      ]);
      if (gen !== loadGen.current) return;
      setOrder(o);
      setLedger(l);
    } catch (e) {
      if (gen !== loadGen.current) return;
      setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    } finally {
      if (gen === loadGen.current) setLoading(false);
    }
  }, [orderId, api]);

  useEffect(() => {
    const requests = loadGen;
    const cancel = deferEffect(() => { void load(); });
    return () => { cancel(); requests.current++; };
  }, [load]);

  useOnKeyChange(orderId, () => {
    setSmsOpen(false);
    setSmsDefault("");
    setSmsToken(null);
  });
  useEffect(() => { lostRefund.current = null; }, [orderId]);

  const run = async (key: string, action: () => Promise<unknown>, okMessage: string): Promise<boolean> => {
    setBusyKey(key);
    setFailure(null);
    setShortfall(null);
    try {
      const landed = key === "refund" && lostRefund.current !== null && (await api.ledger(orderId)).totals.refundedAmount !== lostRefund.current;
      if (!landed) await action();
      if (key === "refund") lostRefund.current = null;
      toast.success(landed ? "Өмнөх буцаалт бүртгэгдсэн байсан. Дахин бүртгээгүй." : okMessage);
      await load(true);
      onChanged();
      return true;
    } catch (e) {
      const lost = key === "refund" && orderReplyLost(e);
      if (lost) lostRefund.current ??= ledger?.totals.refundedAmount ?? 0;
      if (paidWhileCancelling(e)) await load(true);
      setFailure({ key, message: lost ? `${messageOf(e)} Дахин дарахад давхар бүртгэхгүй.` : messageOf(e) });
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  const openPaySms = async () => {
    if (!order) return;
    setFailure(null);
    setBusyKey("leasing-sms");
    try {
      const preview = await leasingApi.previewOrderSms(order.id);
      setSmsDefault(preview.text);
      setSmsToken(preview.previewToken);
      setSmsAttempts(orderAttempts());
      setSmsOpen(true);
    } catch (e) {
      setFailure({ key: "leasing-sms", message: messageOf(e, "Урьдчилан харах боломжгүй.") });
    } finally {
      setBusyKey(null);
    }
  };

  const sendPaySms = async (text: string) => {
    if (!order) return;
    const canEdit = !hasCustomizedSms(order.customer.id);
    const custom = canEdit && !smsTextsEqual(text, smsDefault);
    setBusyKey("leasing-sms");
    setFailure(null);
    try {
      const preview = custom
        ? await leasingApi.previewOrderSms(order.id, text)
        : { previewToken: smsToken, text };
      if (!preview.previewToken) throw new Error("Preview token алга.");
      const result = await leasingApi.sendOrderSms(
        order.id,
        "pay_reminder",
        custom ? preview.text : undefined,
        preview.previewToken,
        smsAttempts.keyFor([order.id, preview.text]),
      );
      if (custom) {
        markCustomizedSms(order.customer.id);
        setSmsTick((n) => n + 1);
      }
      toast.success(smsStatusLabel(result.smsStatus ?? "queued"));
      setSmsOpen(false);
      void load(true);
      onChanged();
    } catch (e) {
      setFailure({ key: "leasing-sms", message: messageOf(e, "SMS илгээгдсэнгүй.") });
    } finally {
      setBusyKey(null);
    }
  };

  const changeStatus = async (status: OrderStatus, force?: boolean) => {
    setBusyKey(`status:${status}`);
    setFailure(null);
    setShortfall(null);
    try {
      await api.setOrderStatus(orderId, status, undefined, force);
      toast.success(`Төлөв «${ORDER_STATUS_LABEL[status]}» боллоо.`);
      await load(true);
      onChanged();
    } catch (e) {
      if (paidWhileCancelling(e)) await load(true);
      const missing = e instanceof ApiError ? (e.details as { missing?: number } | undefined)?.missing : undefined;
      if (e instanceof ApiError && e.status === 409 && typeof missing === "number" && missing > 0) setShortfall({ status, missing });
      else setFailure({ key: "status", message: messageOf(e) });
    } finally {
      setBusyKey(null);
    }
  };

  const revertStatus = async () => {
    setBusyKey("status:revert");
    setFailure(null);
    setShortfall(null);
    try {
      await api.revertOrderStatus(orderId);
      toast.success("Төлөв нэг алхам буцаагдлаа.");
      await load(true);
      onChanged();
    } catch (e) {
      setFailure({ key: "status", message: messageOf(e) });
    } finally {
      setBusyKey(null);
    }
  };

  const runLocalExport = (mode: "print" | "excel", columns: OrderExportSelection) => {
    if (!order) return;
    try {
      setExportBusy(true);
      if (mode === "excel") {
        downloadOrdersExcel([order], `${order.code}.csv`, columns);
        toast.success("Excel татагдлаа.");
      } else {
        printOrders([order], columns);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Экспорт хийж чадсангүй.");
    } finally {
      setExportBusy(false);
    }
  };

  return {
    order,
    ledger,
    qpay,
    qpayLoading,
    loading,
    busyKey,
    busy,
    error,
    failure,
    workspace,
    canWrite,
    leasingPortal,
    leasingOrder,
    lockShopPayments,
    canWritePayments,
    canWriteStatus,
    canCancelItems,
    shortfall,
    setShortfall,
    exportOpen,
    setExportOpen,
    exportBusy,
    smsOpen,
    setSmsOpen,
    smsDefault,
    smsTick,
    load,
    run,
    openPaySms,
    sendPaySms,
    changeStatus,
    revertStatus,
    runLocalExport,
  };
}
