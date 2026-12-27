import { describe, expect, it, vi } from 'vitest';
import { conflict } from '../src/lib/errors.js';

const consumeReadyStockMock = vi.fn();
const commitReadyStockMock = vi.fn();

vi.mock('../src/lib/audit.js', () => ({ audit: vi.fn(async () => {}) }));
vi.mock('../src/services/readyStock.js', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/services/readyStock.js')>();
  return {
    ...actual,
    consumeReadyStock: (...args: unknown[]) => consumeReadyStockMock(...args),
    commitReadyStock: (...args: unknown[]) => commitReadyStockMock(...args),
  };
});

import { commitOrderReadyStock } from '../src/services/stockHold.js';

function itemOf(hold: string, extra: Record<string, unknown> = {}) {
  return {
    id: 'item-1',
    orderId: 'o1',
    qty: 1,
    unitPrice: 33_000,
    nameSnapshot: 'Цамц',
    stockHold: hold,
    cancelledAt: null,
    handedOverAt: null,
    stockShortfall: false,
    size: null,
    color: null,
    selections: {},
    round: {
      id: 'r1',
      closeAt: null,
      stock: 0,
      reserved: 0,
      available: 0,
      status: 'SOLD_OUT',
      skuStocks: [],
      product: { name: 'Цамц' },
    },
    ...extra,
  };
}

function txOf(item: ReturnType<typeof itemOf>) {
  const exceptions: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  return {
    exceptions,
    updates,
    tx: {
      $queryRaw: vi.fn(async () => []),
      orderItem: {
        findMany: vi.fn(async () => [item]),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          updates.push(data);
          Object.assign(item, data);
          return item;
        }),
      },
      moneyException: {
        create: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          exceptions.push(data);
          return data;
        }),
      },
    },
  };
}

describe('хоцорсон төлбөрийн нөөц', () => {
  it('CONSUMED мөрийг дахин зарлагадахгүй', async () => {
    consumeReadyStockMock.mockReset();
    commitReadyStockMock.mockReset();
    const item = itemOf('CONSUMED');
    const { tx, exceptions } = txOf(item);
    await commitOrderReadyStock(tx as never, { id: 'o1', status: 'NEW', deletedAt: null }, 'qpay');
    expect(consumeReadyStockMock).not.toHaveBeenCalled();
    expect(commitReadyStockMock).not.toHaveBeenCalled();
    expect(exceptions).toHaveLength(0);
    expect(item.stockHold).toBe('CONSUMED');
  });

  // Мөнгөний анхааруулгыг payments.ts үүсгэнэ: latePayment.isolated.test.ts.
  it.each([
    ['цуцлагдсан', { status: 'CANCELLED', deletedAt: null }],
    ['устгасан', { status: 'CANCELLED', deletedAt: new Date('2026-09-18T00:00:00.000Z') }],
  ])('%s захиалгын барааг хасахгүй, дутагдал гэж тэмдэглэхгүй', async (_name, state) => {
    consumeReadyStockMock.mockReset();
    commitReadyStockMock.mockReset();
    for (const hold of ['RELEASED', 'RESERVED', 'NONE']) {
      const item = itemOf(hold);
      const { tx, exceptions, updates } = txOf(item);
      await commitOrderReadyStock(tx as never, { id: 'o1', ...state }, 'qpay');
      expect(exceptions).toHaveLength(0);
      expect(updates).toHaveLength(0);
      expect(item).toMatchObject({ stockHold: hold, stockShortfall: false });
    }
    expect(consumeReadyStockMock).not.toHaveBeenCalled();
    expect(commitReadyStockMock).not.toHaveBeenCalled();
  });

  it('цуцлаагүй ч үлдэгдэлгүй бол STOCK_SHORTFALL бүртгэнэ', async () => {
    consumeReadyStockMock.mockReset();
    commitReadyStockMock.mockReset();
    consumeReadyStockMock.mockRejectedValue(conflict('Цамц: үлдэгдэл хүрэлцэхгүй.'));
    const item = itemOf('RELEASED');
    const { tx, exceptions } = txOf(item);
    await commitOrderReadyStock(tx as never, { id: 'o1', status: 'NEW', deletedAt: null }, 'qpay');
    expect(exceptions).toEqual([
      expect.objectContaining({ kind: 'STOCK_SHORTFALL', orderId: 'o1', amount: 33_000 }),
    ]);
    expect(item.stockHold).toBe('RELEASED');
    expect(item.stockShortfall).toBe(true);
    expect(item.handedOverAt).toBe(null);
  });
});
