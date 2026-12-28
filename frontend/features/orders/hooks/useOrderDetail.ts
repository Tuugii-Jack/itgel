"use client";

import { orderFile } from "@/lib/orderName";
import { deferEffect } from "@/lib/deferEffect";
import { useOnKeyChange } from "@/lib/syncKey";
import { useCallback, useEffect, useRef, useState } from "react";
import { ORDER_STATUS_LABEL } from "@/components/admin/shared";
import { adminApi, ApiError, leasingApi } from "@/lib/api";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { downloadOrdersExcel, printOrders, type OrderExportSelection } from "@/lib/printing/orderExport";
import { orderAttempts, orderReplyLost } from "@/lib/orderAttempt";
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

/** Цуцлах, төлбөр бүртгэх гэтэл мөнгө орсон, эсвэл төлөв нь аль хэдийн өөр болсон: дэлгэц дээрх нь хуучин тул дахин ачаална. */
function outdated(error: unknown): boolean {
  const code = error instanceof ApiError ? (error.details as { code?: string } | undefined)?.code : undefined;
  return code !== undefined && ["CANCEL_ORDER_PAID", "STATUS_CHANGED", "DUE_CHANGED", "QPAY_PAID"].includes(code);
}
const CHECK_AGAIN = "Захиалгыг дахин уншлаа: бүртгэгдсэн эсэхийг хараад, болоогүй бол дахин дарна уу.";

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

  /** `quiet` — үйлдлийн алдааны дараах шинэчлэл: өөрөө алдаа гаргахгүй. Шинэ мэдээлэл ирсэн бол `true`. */
  const load = useCallback(async (background = false, quiet = false): Promise<boolean> => {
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
      if (gen !== loadGen.current) return false;
      setOrder(o);
      setLedger(l);
      return true;
    } catch (e) {
      if (gen === loadGen.current && !quiet) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
      return false;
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

  /** Хариу нь ирээгүй бол үйлдэл болсон байж магадгүй: дахин дарахаас нь өмнө одоогийн байдлыг харуулна. */
  const explain = async (e: unknown): Promise<string> => {
    if (outdated(e)) await load(true, true);
    return orderReplyLost(e) && (await load(true, true)) ? `${messageOf(e)} ${CHECK_AGAIN}` : messageOf(e);
  };

  const run = async (key: string, action: () => Promise<unknown>, okMessage: string): Promise<boolean> => {
    setBusyKey(key);
    setFailure(null);
    setShortfall(null);
    try {
      await action();
      toast.success(okMessage);
      await load(true);
      onChanged();
      return true;
    } catch (e) {
      setFailure({ key, message: await explain(e) });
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
      const message = await explain(e);
      const missing = e instanceof ApiError ? (e.details as { missing?: number } | undefined)?.missing : undefined;
      if (e instanceof ApiError && e.status === 409 && typeof missing === "number" && missing > 0) setShortfall({ status, missing });
      else setFailure({ key: "status", message });
    } finally {
      setBusyKey(null);
    }
  };

  const revertStatus = async () => {
    if (!order) return;
    setBusyKey("status:revert");
    setFailure(null);
    setShortfall(null);
    try {
      await api.revertOrderStatus(orderId, order.status);
      toast.success("Төлөв нэг алхам буцаагдлаа.");
      await load(true);
      onChanged();
    } catch (e) {
      setFailure({ key: "status", message: await explain(e) });
    } finally {
      setBusyKey(null);
    }
  };

  const runLocalExport = (mode: "print" | "excel", columns: OrderExportSelection) => {
    if (!order) return;
    try {
      setExportBusy(true);
      if (mode === "excel") {
        downloadOrdersExcel([order], `${orderFile(order)}.csv`, columns);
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
