import { AppError } from '../../lib/errors.js';
import type { QpayAccountKind } from '../../integrations/qpay/client.js';

/**
 * manual — админ: QPay ажиллахгүй байсан ч цуцална, нэхэмжлэлийг cron дахин цуцална.
 * auto — систем: QPay хариу өгөхгүй бол захиалгыг алгасаж, дараагийн удаа оролдоно.
 */
export type CancelMode = 'manual' | 'auto';

/** Олон захиалга дараалуулан цуцлахад хуваалцах хугацаа, ажиллахгүй байгаа дансууд. */
export interface CancelRun {
  until: number;
  down: Set<QpayAccountKind>;
}

/** Анхдагч нь админы хүсэлт: вэб 15 секунд хүлээдэг тул түүнээс өмнө хариулна. */
export function startCancelRun(budgetMs = 12_000): CancelRun {
  return { until: Date.now() + budgetMs, down: new Set() };
}

/** Автомат цуцлалт хойшилсон эсэх (алдаа биш, дараагийн удаа дахин оролдоно). */
export function isCancelDeferred(error: unknown): boolean {
  const code = error instanceof AppError ? (error.details as { code?: string } | undefined)?.code : undefined;
  return code === 'CANCEL_QPAY_UNAVAILABLE' || code === 'CANCEL_TIME_BUDGET';
}
