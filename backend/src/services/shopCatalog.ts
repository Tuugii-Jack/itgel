import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { byName } from '../lib/alphabet.js';
import { seenRoundWhere, shopRoundWhere } from '../lib/roundShop.js';
import { publicProduct } from './serialize.js';
import { districtList, districtNames, getSettingsCached, publicLeasingOf } from './settings.js';
import { qpayPublicStatus, leasingQpayPublicStatus } from './qpay.js';
import { hasPublicLeasingContact, publicLeasingContactOf } from '../lib/leasingContact.js';
import { SKU_STOCKS } from '../lib/skuStock.js';
import {
  indexExpiredReserved,
  loadExpiredReservedHolds,
  overlaySellableOnRound,
  unpaidHoldCutoff,
} from '../lib/expiredReadyHold.js';

const ORDER_PREVIEW = 8;
const READY_PAGE = 20;

export async function overlaySellableRounds<T extends Parameters<typeof overlaySellableOnRound>[0]>(
  rounds: T[],
  now = new Date(),
): Promise<T[]> {
  const readyIds = rounds.filter((row) => row.closeAt === null).map((row) => row.id);
  if (readyIds.length === 0) return rounds;
  const settings = await getSettingsCached();
  const cutoff = unpaidHoldCutoff(settings.unpaidCancelHours, now);
  if (!cutoff) return rounds;
  const index = indexExpiredReserved(await loadExpiredReservedHolds(prisma, cutoff, readyIds));
  return rounds.map((row) => overlaySellableOnRound(row, index));
}

const listProductSelect = {
  id: true,
  name: true,
  categoryId: true,
  images: true,
  combos: true,
  category: { select: { id: true, name: true } },
  variants: {
    orderBy: { sortOrder: 'asc' as const },
    select: { kind: true, value: true, sortOrder: true },
  },
} satisfies Prisma.ProductSelect;

/** Жагсаалт — size chart, тайлбар, бүх зураг хэрэггүй. */
export function listRoundInclude(type?: 'order' | 'ready'): Prisma.ProductRoundInclude {
  return {
    product: { select: listProductSelect },
    optionPrices: {
      select: { kind: true, value: true, selections: true, sellPrice: true, costPrice: true },
    },
    ...(type === 'order'
      ? {}
      : { skuStocks: { ...SKU_STOCKS, select: { selections: true, stock: true, reserved: true, available: true } } }),
  };
}

export const detailRoundInclude = {
  product: {
    include: {
      category: true,
      variants: { orderBy: { sortOrder: 'asc' as const } },
      sizeChart: { orderBy: { sortOrder: 'asc' as const } },
    },
  },
  optionPrices: true,
  skuStocks: SKU_STOCKS,
} satisfies Prisma.ProductRoundInclude;

export async function listShopRounds(opts: {
  type?: 'order' | 'ready';
  category?: string;
  q?: string;
  page: number;
  pageSize: number;
  sort: 'new' | 'priceAsc' | 'priceDesc' | 'closing';
  now?: Date;
}) {
  const now = opts.now ?? new Date();
  const where: Prisma.ProductRoundWhereInput = {
    product: {
      deletedAt: null,
      ...(opts.category ? { categoryId: opts.category } : {}),
      ...(opts.q
        ? {
            OR: [
              { name: { contains: opts.q, mode: 'insensitive' } },
              { description: { contains: opts.q, mode: 'insensitive' } },
            ],
          }
        : {}),
    },
    AND: [
      shopRoundWhere(now),
      ...(opts.type === 'order' ? [{ closeAt: { not: null } as const }] : []),
      ...(opts.type === 'ready'
        ? [
            { closeAt: null },
            { OR: [{ available: { gt: 0 } }, { reserved: { gt: 0 } }] },
          ]
        : []),
      ...(opts.type
        ? []
        : [
            {
              OR: [
                { closeAt: { not: null } },
                { closeAt: null, OR: [{ available: { gt: 0 } }, { reserved: { gt: 0 } }] },
              ],
            },
          ]),
    ],
  };

  const orderBy: Prisma.ProductRoundOrderByWithRelationInput =
    opts.sort === 'priceAsc'
      ? { sellPrice: 'asc' }
      : opts.sort === 'priceDesc'
        ? { sellPrice: 'desc' }
        : opts.sort === 'closing'
          ? { closeAt: 'asc' }
          : { createdAt: 'desc' };

  const [total, rounds, nextStartAt] = await Promise.all([
    prisma.productRound.count({ where }),
    prisma.productRound.findMany({
      where,
      orderBy,
      skip: (opts.page - 1) * opts.pageSize,
      take: opts.pageSize,
      include: listRoundInclude(opts.type),
    }),
    opts.type === 'ready' ? null : nextUnseenStart(now),
  ]);

  const sellable = await overlaySellableRounds(rounds as Parameters<typeof overlaySellableOnRound>[0][], now);

  return {
    data: sellable.map((r) =>
      publicProductListItem(r as Parameters<typeof publicProduct>[0], now),
    ),
    meta: {
      total,
      page: opts.page,
      pageSize: opts.pageSize,
      pages: Math.ceil(total / opts.pageSize),
      ...(nextStartAt && { nextStartAt: nextStartAt.toISOString() }),
    },
  };
}

/**
 * Одоо харагдахгүй байгаа бараанаас хамгийн түрүүнд эхлэх цаг. Барааг нь хэлэхгүй. Кэшлэгдсэн хуудас энэ цаг өнгөрснийг мэдэж
 * жагсаалтаа нэг удаа шинэчилнэ: эс тэгвэл шинэ бараа хэдэн минут харагдахгүй.
 */
async function nextUnseenStart(now: Date): Promise<Date | null> {
  const { _min } = await prisma.productRound.aggregate({
    where: { deletedAt: null, status: 'ACTIVE', closeAt: { gt: now }, startAt: { gt: now }, showBeforeStart: false, product: { deletedAt: null } },
    _min: { startAt: true },
  });
  return _min.startAt;
}

/** Карт дээр хэрэггүй талбарыг хасна — дэлгэрэнгүй `/products/:id` дээр бүрэн ирнэ. */
export function publicProductListItem(
  round: Parameters<typeof publicProduct>[0],
  now = new Date(),
) {
  const full = publicProduct(round, now);
  return {
    ...full,
    description: null,
    images: full.images.slice(0, 1),
    sizeChart: [] as typeof full.sizeChart,
    optionPrices: [] as typeof full.optionPrices,
    skuStocks: full.type === 'order' ? [] : full.skuStocks,
    combos: [] as typeof full.combos,
  };
}

export async function listShopCategories(now = new Date()) {
  const categories = await prisma.category.findMany({
    where: {
      isActive: true,
      deletedAt: null,
      products: {
        some: {
          deletedAt: null,
          rounds: {
            some: {
              deletedAt: null,
              status: { in: ['ACTIVE', 'SOLD_OUT'] },
              OR: [
                { closeAt: { gt: now } },
                { closeAt: null, available: { gt: 0 } },
                { closeAt: null, reserved: { gt: 0 } },
              ],
              AND: [seenRoundWhere(now)],
            },
          },
        },
      },
    },
    select: { id: true, name: true, sortOrder: true },
  });
  return categories.sort(byName).map((c) => ({
    id: c.id,
    name: c.name,
    sortOrder: c.sortOrder,
    productCount: 1,
  }));
}

export async function listShopAds() {
  return prisma.ad.findMany({
    where: { deletedAt: null, isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    select: { id: true, title: true, imageUrl: true, linkUrl: true },
  });
}

export async function publicStorePayload() {
  const settings = await getSettingsCached();
  return {
    storeName: settings.storeName,
    phone: settings.phone,
    address: settings.address,
    workHours: settings.workHours,
    facebookUrl: settings.facebookUrl,
    deliveryDistricts: districtNames(settings),
    /** Хүргэлтийн ачаалал ихтэй: сонгохын өмнө анхааруулна. */
    deliveryBusy: settings.deliveryBusy,
    deliveryFees: districtList(settings),
    bank: null,
    leasingBank: settings.leasingBankAccountNumber
      ? {
          name: settings.leasingBankName,
          accountNumber: settings.leasingBankAccountNumber,
          accountName: settings.leasingBankAccountName,
          note: settings.leasingPaymentNote,
        }
      : null,
    qpay: qpayPublicStatus(),
    leasingQpay: leasingQpayPublicStatus(),
    unpaidCancelHours: settings.unpaidCancelHours,
    storageFreeDays: settings.storageFreeDays,
    storageFeePerDay: settings.storageFeePerDay,
    leasing: publicLeasingOf(settings),
    leasingContact: hasPublicLeasingContact(publicLeasingContactOf(settings))
      ? publicLeasingContactOf(settings)
      : null,
  };
}

/** Нүүр — нэг хүсэлтээр store + ангилал + зар + хоёр жагсаалт. */
export async function shopHome(now = new Date()) {
  const [store, categories, ads, order, ready] = await Promise.all([
    publicStorePayload(),
    listShopCategories(now),
    listShopAds(),
    listShopRounds({
      type: 'order',
      page: 1,
      pageSize: ORDER_PREVIEW,
      sort: 'closing',
      now,
    }),
    listShopRounds({
      type: 'ready',
      page: 1,
      pageSize: READY_PAGE,
      sort: 'new',
      now,
    }),
  ]);
  return { store, categories, ads, order, ready };
}
