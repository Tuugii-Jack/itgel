"use client";

import { useEffect, useState } from "react";
import { deferEffect } from "@/lib/deferEffect";
import { AskButton, Button, Confirm, ErrorNote } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { money, recentInline } from "@/lib/format";
import type { AdminOrderQpay, QpayPaymentRow } from "@/types";

type OrderQpayApi = {
  checkOrderQpay: typeof adminApi.checkOrderQpay;
  orderQpayPayments: typeof adminApi.orderQpayPayments;
  cancelOrderQpayInvoice: typeof adminApi.cancelOrderQpayInvoice;
  cancelOrderQpayPayment: typeof adminApi.cancelOrderQpayPayment;
  refundOrderQpayPayment: typeof adminApi.refundOrderQpayPayment;
};

async function fetchQpayPaymentRows(
  api: OrderQpayApi,
  orderId: string,
  invoiceId: string | null | undefined,
  ready: boolean | undefined,
): Promise<{ rows: QpayPaymentRow[]; error: string | null }> {
  if (!invoiceId || !ready) return { rows: [], error: null };
  try {
    const list = await api.orderQpayPayments(orderId);
    return { rows: list.rows, error: null };
  } catch (e) {
    return {
      rows: [],
      error: e instanceof ApiError ? e.message : "Жагсаалт авахад алдаа.",
    };
  }
}

/** Захиалгын QPay: шалгах нь гол товч, нэхэмжлэлийн дугаар, цуцлах нь нээгдэх хэсэгт. */
export function OrderQpayCard({
  orderId,
  qpay,
  disabled,
  failure,
  main,
  onAction,
  readOnly,
  api = adminApi,
}: {
  orderId: string;
  qpay: AdminOrderQpay | null;
  disabled: boolean;
  failure: { key: string; message: string } | null;
  /** Төлбөр дутуу: шалгах нь гол үйлдэл. */
  main: boolean;
  onAction: (
    key: string,
    action: () => Promise<unknown>,
    okMessage: string,
  ) => Promise<unknown>;
  readOnly?: boolean;
  api?: OrderQpayApi;
}) {
  const [rows, setRows] = useState<QpayPaymentRow[]>([]);
  const [listError, setListError] = useState<string | null>(null);

  const loadPayments = async () => {
    const result = await fetchQpayPaymentRows(api, orderId, qpay?.invoiceId, qpay?.ready);
    setRows(result.rows);
    setListError(result.error);
  };

  useEffect(
    () =>
      deferEffect(() => {
        void fetchQpayPaymentRows(api, orderId, qpay?.invoiceId, qpay?.ready).then((result) => {
          setRows(result.rows);
          setListError(result.error);
        });
      }),
    [api, orderId, qpay?.invoiceId, qpay?.ready],
  );

  if (!qpay) return null;
  const name = qpay.account === "leasing" ? "Лизингийн QPay" : "QPay";
  const failed = (key: string) => failure?.key.startsWith(key) && failure.message;

  const { combined } = qpay;
  if (!qpay.ready || (!qpay.invoiceId && !combined)) {
    return (
      <p className="m-0 text-[15px] leading-[1.45] text-ink-2">
        {!qpay.ready ? (qpay.enabled ? `${name} тохиргоо дутуу, нэхэмжлэл шалгаж чадахгүй.` : `${name} идэвхгүй.`) : `${name} нэхэмжлэл алга. Хэрэглэгч QR авсны дараа энд шалгана.`}
      </p>
    );
  }
  const problem = failed("qpay-") || listError;
  return (
    <div className="flex flex-col gap-3">
      {!readOnly && (
        <Button
          size="bar"
          variant={main ? "primary" : "outline"}
          full
          disabled={disabled}
          busyText="Шалгаж байна…"
          onClick={() => onAction("qpay-check", async () => { await api.checkOrderQpay(orderId); await loadPayments(); }, "QPay шалгалаа.")}
        >
          {name} төлбөр шалгах
        </Button>
      )}
      {problem && <ErrorNote>{problem}</ErrorNote>}
      {combined && (
        <div className="tnum rounded-[14px] bg-surface p-4 text-[15px] leading-[1.45]">
          <strong className="block text-[16px]">Нийтийн QR нээлттэй, {recentInline(combined.invoiceAt)}</strong>
          {combined.orderCodes.length} захиалга, нийт {money(combined.amount)}. Энэ захиалгад {money(combined.share)}.
        </div>
      )}
      {qpay.invoiceId && <details className="text-[15px] text-ink-2">
        <summary className="flex min-h-11 cursor-pointer items-center">{name} нэхэмжлэл{qpay.invoiceAt ? `, ${recentInline(qpay.invoiceAt)}` : ""}</summary>
        <div className="tnum mb-3 wrap-anywhere">{qpay.invoiceId}</div>
        {!readOnly && (
          <AskButton
            size="sm"
            variant="outline"
            disabled={disabled}
            question="QPay нэхэмжлэлийг цуцлах уу?"
            detail="Хэрэглэгч дахин QR авах боломжтой."
            yes="Тийм, цуцлах"
            busyText="Цуцалж байна…"
            danger
            onYes={() => onAction("qpay-cancel-invoice", () => api.cancelOrderQpayInvoice(orderId), "Нэхэмжлэл цуцлагдлаа.")}
          >
            Нэхэмжлэл цуцлах
          </AskButton>
        )}
      </details>}
      {/* Хожуу ирдэг тул хамгийн доор: дарах гэж байсан товч хөдлөхгүй. */}
      {rows.map((row) => (
        <PaymentRow
          key={row.paymentId}
          row={row}
          readOnly={readOnly}
          disabled={disabled}
          onCancel={() => onAction(`qpay-cancel:${row.paymentId}`, async () => { await api.cancelOrderQpayPayment(orderId, row.paymentId); await loadPayments(); }, "QPay төлбөр цуцлагдлаа.")}
          onRefund={() => onAction(`qpay-refund:${row.paymentId}`, async () => { await api.refundOrderQpayPayment(orderId, row.paymentId); await loadPayments(); }, "QPay буцаалт хийгдлээ.")}
        />
      ))}
    </div>
  );
}

const ASK = {
  cancel: { question: "QPay төлбөрийг цуцлах уу?", yes: "Тийм, цуцлах", busyText: "Цуцалж байна…" },
  refund: { question: "QPay-ээр буцаалт хийх үү?", yes: "Тийм, буцаах", busyText: "Буцааж байна…" },
};

function PaymentRow({
  row,
  readOnly,
  disabled,
  onCancel,
  onRefund,
}: {
  row: QpayPaymentRow;
  readOnly?: boolean;
  disabled: boolean;
  onCancel: () => Promise<unknown>;
  onRefund: () => Promise<unknown>;
}) {
  const [ask, setAsk] = useState<keyof typeof ASK | null>(null);
  return (
    <div className="flex flex-wrap items-start justify-between gap-3 border-t border-line pt-3 text-[14px]">
      <div className="min-w-0 flex-1 basis-40">
        <div className="tnum break-all">{row.paymentId}</div>
        <div className="text-ink-2">
          {row.status ?? "төлөв үгүй"}
          {row.wallet ? ` · ${row.wallet}` : ""}
          {row.date ? ` · ${row.date}` : ""}
        </div>
      </div>
      <span className="tnum text-[16px] font-semibold">{money(row.amount)}</span>
      {!readOnly && (ask ? (
        <Confirm
          {...ASK[ask]}
          danger
          onNo={() => setAsk(null)}
          onYes={async () => {
            await (ask === "cancel" ? onCancel() : onRefund());
            setAsk(null);
          }}
        >
          <span className="tnum">{money(row.amount)}</span>
        </Confirm>
      ) : (
        <div className="flex w-full justify-end gap-2">
          <Button size="sm" variant="outline" disabled={disabled} onClick={() => setAsk("cancel")}>Цуцлах</Button>
          <Button size="sm" variant="danger" disabled={disabled} onClick={() => setAsk("refund")}>Буцаах</Button>
        </div>
      ))}
    </div>
  );
}
