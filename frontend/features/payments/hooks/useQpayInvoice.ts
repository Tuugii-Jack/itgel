import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { isLeasingSplitPay, leasingNowPayAmount } from "@/lib/leasing";
import { autoInvoiceDedupeKey, shouldIssueAutoInvoice } from "@/lib/qpayAutoInvoice";
import { useOnKeyChange } from "@/lib/syncKey";
import { useToast } from "@/lib/toast";
import type { PublicOrder, QpayInvoice } from "@/types";

export type PayPurpose = "ORDER" | "CARGO";

/**
 * Нэг төлбөрийн QPay нэхэмжлэл: үүсгэх, шалгах, банкны аппаас буцаж ирэхэд өөрөө шалгах.
 *
 * Лизингийн хуваарьт төлөлтөөс бусад дүн тодорхой тул QR шууд гарна. Хуваарьт төлөлтийг хэрэглэгч
 * «QPay-ээр төлөх» дарж, эсвэл өөр дүн сонгож эхлүүлнэ.
 */
export function useQpayInvoice({ order, ready, purpose, onPaid, onPayAttempt }: {
  order: PublicOrder;
  ready: boolean;
  purpose: PayPurpose;
  onPaid?: () => void;
  onPayAttempt?: () => void;
}) {
  const toast = useToast();
  const attempt = useRef(onPayAttempt);
  useEffect(() => {
    attempt.current = onPayAttempt;
  }, [onPayAttempt]);
  const lastAutoInvoiceKey = useRef<string | null>(null);
  const invoiceRequest = useRef(0);
  const [invoice, setInvoice] = useState<QpayInvoice | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Хэрэглэгч шалгасан ч төлбөр хараахан ирээгүй. */
  const [notYet, setNotYet] = useState(false);
  /** Харуулж байсан QR хаагдсан: өөр төхөөрөмж дээр, эсвэл бусад захиалгатайгаа хамт шинэ QR гарсан. */
  const [stale, setStale] = useState(false);

  const cargo = purpose === "CARGO";
  const fee = Boolean(!cargo && order.isLeasing && (order.nextPayKind === "FEE" || !order.leasingFeePaid));
  const split = !cargo && isLeasingSplitPay(order);
  const cargoDue = order.unpaidCargoFee ?? 0;
  const amount = cargo ? cargoDue : fee || split ? leasingNowPayAmount(order) : (order.nextPayAmount ?? order.dueAmount);

  const issue = useCallback(async (chosen?: number, source: "auto" | "user" = "auto") => {
    const generation = ++invoiceRequest.current;
    if (source === "user") attempt.current?.();
    setBusy(true);
    setError(null);
    setNotYet(false);
    setStale(false);
    try {
      const next = await api.createQpayInvoice(
        order.code,
        cargo ? { purpose: "CARGO" } : chosen != null && chosen > 0 ? { amount: chosen } : undefined,
      );
      if (generation === invoiceRequest.current) setInvoice(next);
    } catch (e) {
      if (generation !== invoiceRequest.current) return;
      setError(e instanceof ApiError ? e.message : "QPay нэхэмжлэл үүсгэж чадсангүй.");
      // Өмнөх QR-аар төлсөн нь одоо бүртгэгдсэн, төлбөрийн хэлбэр солигдсон, эсвэл ажилтан захиалгыг зассан: захиалгаа шинэчилнэ.
      const code = e instanceof ApiError ? (e.details as { code?: string } | undefined)?.code : undefined;
      if (code === "QPAY_PAYMENT_RECORDED" || code === "PAY_METHOD_CHANGED" || code === "ORDER_CHANGED") onPaid?.();
    } finally {
      if (generation === invoiceRequest.current) setBusy(false);
    }
  }, [cargo, onPaid, order.code]);

  /** Дүн солиход өмнөх QR хүчингүй: хожуу ирсэн хариу ч гарахгүй. */
  const reset = useCallback(() => {
    invoiceRequest.current += 1;
    setBusy(false);
    setInvoice(null);
    setError(null);
  }, []);

  // Дүн өөрчлөгдөх (ажилтан мөр цуцалсан), ижил дүнтэй хэсэг төлөгдөх (лизингийн үлдэгдэл буурсан) бүрд өмнөх QR хүчингүй.
  const invoiceKey = [ready, order.code, purpose, order.nextPayKind ?? "", order.leasingFeePaid, split, amount, cargo ? "" : (order.leasingPrincipalDue ?? ""), cargoDue].join("|");
  useOnKeyChange(invoiceKey, () => {
    lastAutoInvoiceKey.current = null;
    if (ready) setInvoice(null);
    setStale(false);
  });

  const autoKind = cargo ? "cargo" : split ? null : fee ? "fee" : "full";
  const autoAmount = autoKind ? amount : 0;
  useEffect(() => {
    if (!ready || !autoKind || (cargo && cargoDue <= 0)) return;
    const key = autoInvoiceDedupeKey({ code: order.code, kind: autoKind, amount: autoAmount });
    return deferEffect(() => {
      if (!shouldIssueAutoInvoice(lastAutoInvoiceKey.current, key)) return;
      lastAutoInvoiceKey.current = key;
      void issue(autoKind === "fee" ? autoAmount : undefined);
    });
  }, [ready, autoKind, autoAmount, cargo, cargoDue, order.code, issue]);

  const shownInvoice = invoice?.invoiceId;
  const verify = useCallback(async (source: "auto" | "user" = "auto") => {
    if (source === "user") attempt.current?.();
    setNotYet(false);
    try {
      const status = await api.qpayVerify(order.code);
      // Лизингт шимтгэл орсон ч нийт үлдэгдэл үлдэнэ — paidAmount өссөн бол амжилт.
      if (status.paid || status.paidAmount > order.paidAmount) {
        toast.success(cargo ? "Карго төлбөр орлоо." : fee ? "Шимтгэл төлөгдлөө. Захиалга үүслээ." : "Төлбөр орлоо.");
        onPaid?.();
      } else {
        if (source === "user") setNotYet(true);
        // Нээлттэй байсан QR хаагдсан (ажилтан захиалгыг зассан): шинэ дүнгээр нь дахин үзүүлнэ.
        if (!cargo && shownInvoice && status.invoiceId !== shownInvoice) {
          setInvoice(null);
          setStale(true);
          onPaid?.();
        }
      }
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Төлбөр шалгаж чадсангүй.");
    }
  }, [cargo, fee, onPaid, order.code, order.paidAmount, shownInvoice, toast]);

  // Банкны аппаас буцаж ирмэгц өөрөө шалгана.
  useEffect(() => {
    if (!ready || !shownInvoice) return;
    const onFocus = () => void verify();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [ready, shownInvoice, verify]);

  return { invoice, busy, error, notYet, stale, amount, cargo, fee, split, issue, reset, verify };
}
