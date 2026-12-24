import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  changeOrderStatus: vi.fn(),
  createItgelSettlementsForOrder: vi.fn(),
  findFirst: vi.fn(),
  recentPayments: vi.fn(async () => 1),
}));

vi.mock('../src/prisma.js', () => ({
  prisma: {
    order: { findFirst: mocks.findFirst },
    payment: { count: mocks.recentPayments },
  },
}));
vi.mock('../src/modules/orders/lifecycle.js', () => ({
  changeOrderStatus: (...args: unknown[]) => mocks.changeOrderStatus(...args),
  advanceOrderInTx: vi.fn(),
}));
vi.mock('../src/services/itgelSettlement.js', () => ({
  createItgelSettlementsForOrder: (...args: unknown[]) => mocks.createItgelSettlementsForOrder(...args),
}));

import { confirmPaidOrder } from '../src/modules/orders/autoConfirm.js';

describe('confirmPaidOrder: лизингийн давталт', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.findFirst.mockResolvedValue({
      id: 'o1',
      status: 'NEW',
      subtotal: 100_000,
      leasingFee: 10_000,
      paidAmount: 10_000,
      refundedAmount: 0,
      storageFee: 0,
      cargoFee: 0,
      shopPaidAmount: 0,
      isLeasing: true,
      deletedAt: null,
      debtClosedAt: null,
    });
    mocks.createItgelSettlementsForOrder.mockResolvedValue(1);
  });

  it('батлах алдааг залгиад NEW дээр өр үүсгэхгүй', async () => {
    mocks.changeOrderStatus.mockRejectedValueOnce(new Error('status locked'));
    await expect(confirmPaidOrder('o1', 'system:qpay', { fresh: false })).rejects.toThrow('status locked');
    expect(mocks.createItgelSettlementsForOrder).not.toHaveBeenCalled();
  });

  it('батлагдсаны дараа retry тооцоо нөхнө, дахин батлахгүй', async () => {
    mocks.findFirst
      .mockResolvedValueOnce({
        id: 'o1',
        status: 'CONFIRMED',
        subtotal: 100_000,
        leasingFee: 10_000,
        paidAmount: 10_000,
        refundedAmount: 0,
        storageFee: 0,
        cargoFee: 0,
        shopPaidAmount: 0,
        isLeasing: true,
        deletedAt: null,
        debtClosedAt: null,
      });
    await confirmPaidOrder('o1', 'system:qpay', { fresh: false });
    expect(mocks.changeOrderStatus).not.toHaveBeenCalled();
    expect(mocks.createItgelSettlementsForOrder).toHaveBeenCalledWith('o1');
  });
});
