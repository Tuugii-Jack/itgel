import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useOnKeyChange } from "@/lib/syncKey";
import { useToast } from "@/lib/toast";
import type { CombinedQpay } from "@/types";

/** Захиалгууд нь өөрчлөгдсөн, эсвэл төлөгдсөн: хуудсаа шинэчилнэ. */
const CHANGED = new Set(["ORDER_CHANGED", "QPAY_PAYMENT_RECORDED", "OTHER_ACCOUNT", "ROUND_CLOSED"]);

/**
 * Хэд хэдэн захиалгын нэг QR: шууд үүснэ, банкны аппаас буцаж ирэхэд өөрөө шалгана. `amountKey` — захиалга бүрийн дүн: өөрчлөгдвөл
 * шинэ QR. Өөр төхөөрөмж дээр шинэ QR гарсан бол энэ нь хаагддаг: өөрөө дахин үүсгэвэл хоёр төхөөрөмж бие биеийнхээ QR-ыг хааж
 * эхэлнэ, тиймээс хэрэглэгч «Шинэ QR авах» дарна (`stale`).
 */
export function useCombinedQpay({ codes, amountKey, ready, onPaid }: { codes: string; amountKey: string; ready: boolean; onPaid: () => void }) {
  const toast = useToast();
  const [invoice, setInvoice] = useState<CombinedQpay | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notYet, setNotYet] = useState(false);
  const [stale, setStale] = useState(false);
  const request = useRef(0), asked = useRef<string | null>(null);

  const issue = useCallback(async () => {
    const current = ++request.current;
    setError(null);
    setNotYet(false);
    setStale(false);
    try {
      const next = await api.combinedQpay(codes.split(","));
      if (current === request.current) setInvoice(next);
    } catch (e) {
      if (current !== request.current) return;
      setError(e instanceof ApiError ? e.message : "QPay нэхэмжлэл үүсгэж чадсангүй.");
      if (e instanceof ApiError && CHANGED.has((e.details as { code?: string } | undefined)?.code ?? "")) onPaid();
    }
  }, [codes, onPaid]);

  useOnKeyChange(`${ready}|${amountKey}`, () => { setInvoice(null); setStale(false); });
  useEffect(() => {
    if (!ready) return;
    return deferEffect(() => {
      if (asked.current === amountKey) return;
      asked.current = amountKey;
      void issue();
    });
  }, [ready, amountKey, issue]);

  const shown = invoice?.invoiceId;
  const verify = useCallback(async (source: "auto" | "user" = "auto") => {
    if (!shown) return;
    setNotYet(false);
    try {
      const status = await api.verifyCombinedQpay(shown);
      if (status.paidAmount > 0) {
        toast.success("Төлбөр орлоо.");
        onPaid();
      } else if (!status.open) {
        setInvoice(null);
        setStale(true);
        onPaid();
      } else if (source === "user") setNotYet(true);
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Төлбөр шалгаж чадсангүй.");
    }
  }, [shown, onPaid, toast]);

  useEffect(() => {
    if (!shown) return;
    const onFocus = () => void verify();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [shown, verify]);

  return { invoice, error, notYet, stale, issue, verify };
}
