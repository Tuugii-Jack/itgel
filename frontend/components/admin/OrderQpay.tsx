"use client";

import { useEffect, useState } from "react";
import { deferEffect } from "@/lib/deferEffect";
import { AskButton, Button, Card, Confirm } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { dayTimeLabel, money } from "@/lib/format";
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

export function OrderQpayCard({
  orderId,
  qpay,
  disabled,
  busyKey,
  onAction,
  readOnly,
  api = adminApi,
}: {
  orderId: string;
  qpay: AdminOrderQpay | null;
  disabled: boolean;
  busyKey: string | null;
  onAction: (
    key: string,
    action: () => Promise<unknown>,
    okMessage: string,
  ) => Promise<void>;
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

  return (
    <Card className="p-4">
      <div className="mb-3 text-[15px] font-medium">
        {qpay.account === "leasing" ? "Лизингийн QPay" : "QPay"}
      </div>
      {!qpay.ready ? (
        <p className="m-0 text-[13px] text-muted">
          {qpay.enabled
            ? "QPay тохиргоо дутуу — нэхэмжлэл шалгаж чадахгүй."
            : "QPay идэвхгүй."}
        </p>
      ) : !qpay.invoiceId ? (
        <p className="m-0 text-[13px] text-muted">
          Энэ захиалгад QPay нэхэмжлэл алга. Хэрэглэгч QR авсны дараа энд харагдана.
        </p>
      ) : (
        <>
          <div className="text-[13px] text-ink-2">
            Нэхэмжлэл{" "}
            <span className="tnum break-all text-ink">{qpay.invoiceId}</span>
            {qpay.invoiceAt ? (
              <span className="text-muted"> · {dayTimeLabel(qpay.invoiceAt)}</span>
            ) : null}
          </div>
          {!readOnly && (
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              size="sm"
              disabled={disabled}
              loading={busyKey === "qpay-check"}
              onClick={() =>
                onAction(
                  "qpay-check",
                  async () => {
                    const result = await api.checkOrderQpay(orderId);
                    await loadPayments();
                    return result;
                  },
                  "QPay шалгалаа.",
                )
              }
            >
              Төлбөр шалгах
            </Button>
            <AskButton
              size="sm"
              variant="outline"
              disabled={disabled}
              question="QPay нэхэмжлэлийг цуцлах уу?"
              detail="Хэрэглэгч дахин QR авах боломжтой."
              yes="Тийм, цуцлах"
              busyText="Цуцалж байна…"
              danger
              onYes={() =>
                onAction(
                  "qpay-cancel-invoice",
                  () => api.cancelOrderQpayInvoice(orderId),
                  "Нэхэмжлэл цуцлагдлаа.",
                )
              }
            >
              Нэхэмжлэл цуцлах
            </AskButton>
          </div>
          )}

          {listError && (
            <p className="mt-3 mb-0 text-[13px] text-danger">{listError}</p>
          )}

          {rows.length > 0 && (
            <div className="mt-3 flex flex-col gap-2">
              {rows.map((row) => (
                <PaymentRow
                  key={row.paymentId}
                  row={row}
                  readOnly={readOnly}
                  disabled={disabled}
                  onCancel={() =>
                    onAction(
                      `qpay-cancel:${row.paymentId}`,
                      async () => {
                        const result = await api.cancelOrderQpayPayment(orderId, row.paymentId);
                        await loadPayments();
                        return result;
                      },
                      "QPay төлбөр цуцлагдлаа.",
                    )
                  }
                  onRefund={() =>
                    onAction(
                      `qpay-refund:${row.paymentId}`,
                      async () => {
                        const result = await api.refundOrderQpayPayment(orderId, row.paymentId);
                        await loadPayments();
                        return result;
                      },
                      "QPay буцаалт хийгдлээ.",
                    )
                  }
                />
              ))}
            </div>
          )}
        </>
      )}
    </Card>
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
