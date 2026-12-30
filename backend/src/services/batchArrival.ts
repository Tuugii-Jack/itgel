import type { Prisma } from '@prisma/client';
import { prisma } from '../prisma.js';
import { audit } from '../lib/audit.js';
import { badRequest, conflict, notFound } from '../lib/errors.js';
import { lockBatchArrival, lockOrders } from '../lib/orderLock.js';
import {
  formatSelectionsLabel,
  itemSelections,
  variantKey,
} from '../lib/options.js';
import { skuKeyOf } from '../lib/skuStock.js';
import { isOrdered } from '../modules/orders/state.js';
import { recordArrivals, releaseArrivals, type ArrivalWrite } from './arrivals.js';
import { unitCargoFee } from './cargoFee.js';
import { recalcOrdersTotals } from './money.js';
import { promoteOrdersToArrived } from './orders.js';
import { lowerStorageFees } from './storageFee.js';
import { syncDeliveriesWithArrivals } from '../lib/itemFulfilment.js';
import { arrivedQtyOf, handedQtyOf, accountedQtyOf, pickableQtyOf } from '../lib/itemQty.js';
import { lockedTransaction } from '../lib/retryDeadlock.js';
import { qtyWithCourier } from '../modules/deliveries/withCourier.js';

export type WaitingLine = {
  id: string;
  orderId: string;
  orderCode?: string;
  qty: number;
  arrivedQty: number;
  handedOverQty?: number;
  orderCreatedAt: Date;
};

export type Allocation = {
  id: string;
  orderId: string;
  orderCode?: string;
  add: number;
  fullyArrived: boolean;
};

/** Түрүүлж захиалсан хүнд эхлээд ширхэг хуваарилна. */
export function allocateFifo(items: WaitingLine[], incoming: number): {
  allocations: Allocation[];
  unused: number;
} {
  if (incoming <= 0) return { allocations: [], unused: 0 };
  const sorted = [...items].sort((a, b) => {
    const t = a.orderCreatedAt.getTime() - b.orderCreatedAt.getTime();
    return t !== 0 ? t : a.id.localeCompare(b.id);
  });
  let left = incoming;
  const allocations: Allocation[] = [];
  for (const item of sorted) {
    if (left <= 0) break;
    const need = item.qty - Math.max(item.arrivedQty, item.handedOverQty ?? 0);
    if (need <= 0) continue;
    const take = Math.min(need, left);
    left -= take;
    const row: Allocation = {
      id: item.id,
      orderId: item.orderId,
      add: take,
      fullyArrived: item.arrivedQty + take >= item.qty,
    };
    if (item.orderCode) row.orderCode = item.orderCode;
    allocations.push(row);
  }
  return { allocations, unused: left };
}

/** Сүүлд хуваарилсан хүмүүсээс буцаана (FIFO-ийн эсрэг). */
export function deallocateLifo(items: WaitingLine[], remove: number): {
  changes: Allocation[];
  shortfall: number;
} {
  if (remove <= 0) return { changes: [], shortfall: 0 };
  const sorted = [...items].sort((a, b) => {
    const t = b.orderCreatedAt.getTime() - a.orderCreatedAt.getTime();
    return t !== 0 ? t : b.id.localeCompare(a.id);
  });
  let left = remove;
  const changes: Allocation[] = [];
  for (const item of sorted) {
    if (left <= 0) break;
    if (item.arrivedQty <= 0) continue;
    const floor = Math.max(0, item.handedOverQty ?? 0);
    const reducible = item.arrivedQty - floor;
    if (reducible <= 0) continue;
    const take = Math.min(reducible, left);
    left -= take;
    const next = item.arrivedQty - take;
    const row: Allocation = {
      id: item.id,
      orderId: item.orderId,
      add: -take,
      fullyArrived: next >= item.qty,
    };
    if (item.orderCode) row.orderCode = item.orderCode;
    changes.push(row);
  }
  return { changes, shortfall: left };
}

export type ArrivalVariant = {
  key: string;
  selections: Record<string, string>;
  label: string;
  orderedQty: number;
  arrivedQty: number;
  remainingQty: number;
  waitingCustomers: number;
  /** Аль хэдийн хүлээлгэн өгсөн — үүнээс бага ирсэн болгож болохгүй. */
  handedOverQty: number;
};

/**
 * Багцад тооцогдох ширхэг: захиалсан (`isOrdered`) бол бүтнээр, төлөөгүй бол ирчихсэн, олгосон хэсэг нь л. Бараагаа үнэтэй сонголтоор сольж
 * үлдэгдэл үүссэн, ADMIN дутуу төлбөртэй оруулсан захиалга ч ирэлтээ хүлээнэ.
 */
function countedQtyOf(item: Parameters<typeof accountedQtyOf>[0] & { order: Parameters<typeof isOrdered>[0] }): number {
  return handedQtyOf(item) > 0 || isOrdered(item.order) ? item.qty! : accountedQtyOf(item);
}

function eligibleOrderWhere(): Prisma.OrderWhereInput {
  return {
    deletedAt: null,
    // Хүлээлгэн өгсөн бараа ирсэн НИЙТ тоонд хэвээр орно.
    status: { not: 'CANCELLED' },
  };
}

export async function summarizeRoundArrivals(
  tx: Prisma.TransactionClient | typeof prisma,
  roundIds: string[],
): Promise<Map<string, ArrivalVariant[]>> {
  const map = new Map<string, ArrivalVariant[]>();
  if (roundIds.length === 0) return map;

  const items = await tx.orderItem.findMany({
    where: {
      roundId: { in: roundIds },
      cancelledAt: null,
      order: eligibleOrderWhere(),
    },
    select: {
      roundId: true,
      qty: true,
      arrivedQty: true,
      handedOverAt: true,
      handedOverQty: true,
      selections: true,
      size: true,
      color: true,
      order: {
        select: {
          id: true,
          status: true,
          customerId: true,
          subtotal: true,
          paidAmount: true,
          refundedAmount: true,
          leasingFee: true,
          shopPaidAmount: true,
        },
      },
    },
  });

  type Agg = {
    selections: Record<string, string>;
    orderedQty: number;
    arrivedQty: number;
    handedOverQty: number;
    waitingCustomers: Set<string>;
  };
  const byRound = new Map<string, Map<string, Agg>>();

  for (const item of items) {
    const counted = countedQtyOf(item);
    if (counted === 0) continue;
    const selections = itemSelections(item);
    const key = variantKey(selections);
    let roundMap = byRound.get(item.roundId);
    if (!roundMap) {
      roundMap = new Map();
      byRound.set(item.roundId, roundMap);
    }
    const agg =
      roundMap.get(key) ??
      ({
        selections,
        orderedQty: 0,
        arrivedQty: 0,
        handedOverQty: 0,
        waitingCustomers: new Set<string>(),
      } satisfies Agg);
    agg.orderedQty += counted;
    agg.arrivedQty += accountedQtyOf(item);
    agg.handedOverQty += handedQtyOf(item);
    if (accountedQtyOf(item) < counted) {
      agg.waitingCustomers.add(item.order.customerId);
    }
    roundMap.set(key, agg);
  }

  for (const roundId of roundIds) {
    const roundMap = byRound.get(roundId);
    const variants: ArrivalVariant[] = roundMap
      ? [...roundMap.entries()]
          .map(([key, agg]) => ({
            key,
            selections: agg.selections,
            label: formatSelectionsLabel(agg.selections),
            orderedQty: agg.orderedQty,
            arrivedQty: agg.arrivedQty,
            remainingQty: Math.max(0, agg.orderedQty - agg.arrivedQty),
            waitingCustomers: agg.waitingCustomers.size,
            handedOverQty: agg.handedOverQty,
          }))
          .sort((a, b) => a.label.localeCompare(b.label, 'mn'))
      : [];
    map.set(roundId, variants);
  }
  return map;
}

export type RegisterArrivalLine = {
  roundId: string;
  selections: Record<string, string>;
  /** Энэ сонголтын ирсэн НИЙТ тоо (нэмэх биш — засаж болно). */
  arrivedQty: number;
};

export type RegisterArrivalResult = {
  allocated: number;
  released: number;
  unused: number;
  ordersArrived: string[];
  ordersReverted: string[];
};

/** Авах боломжтой нэг ч ширхэгтэй, эсвэл бүтэн ирсэн мөртэй захиалга «Ирсэн» хэвээр. Үгүй бол замдаа буцна. */
export async function demoteOrdersMissingArrival(
  tx: Prisma.TransactionClient,
  orderIds: string[],
  actor: string,
  reason: string,
): Promise<string[]> {
  const unique = [...new Set(orderIds)];
  if (unique.length === 0) return [];

  const orders = await tx.order.findMany({
    where: { id: { in: unique }, deletedAt: null, status: 'ARRIVED' },
    select: { id: true, code: true, status: true },
  });
  const demoted: string[] = [];

  for (const order of orders) {
    const items = await tx.orderItem.findMany({
      where: { orderId: order.id, cancelledAt: null },
      select: { qty: true, arrivedQty: true, handedOverQty: true, handedOverAt: true },
    });
    if (items.some((i) => i.arrivedQty >= i.qty || pickableQtyOf(i) > 0)) continue;

    await tx.order.update({
      where: { id: order.id },
      data: { status: 'IN_TRANSIT', arrivedAt: null, arrivalNotifiedAt: null },
    });
    await audit(
      {
        actor,
        action: 'STATUS_REVERT',
        entity: 'Order',
        entityId: order.id,
        before: { status: 'ARRIVED' },
        after: { status: 'IN_TRANSIT', reason },
      },
      tx,
    );
    demoted.push(order.id);
  }
  return demoted;
}

export type RegisterArrivalOpts = {
  expected?: { roundId: string; selections: Record<string, string>; arrivedQty: number }[];
  /** Засвар: ажилтны дэлгэц дээр харсан нийт тоо. Өөр хүн энэ хооронд өөрчилсөн бол дарж бичихгүй. */
  seen?: { roundId: string; selections: Record<string, string>; arrivedQty: number }[];
  reason?: string;
  notes?: ArrivalNoteInput[];
};

export type ArrivalNoteInput = {
  roundId: string;
  selections: Record<string, string>;
  kind: 'DAMAGED' | 'SHORT' | 'EXCESS';
  qty: number;
  note: string;
};

/** Ирсэн тоог сонголт бүрээр тавих нэг мөр. `cargoFee` өгвөл энэ ирэлт тэр үнээр, үгүй бол гаргалтын сүүлийн үнээр. */
type ApplyLine = RegisterArrivalLine & { cargoFee?: number };
type ApplyOpts = Pick<RegisterArrivalOpts, 'expected' | 'notes'> & {
  actor: string;
  now: Date;
  /** Тоо багасгах шалтгаан. Хоосон бол багасгахгүй. */
  reason?: string;
  promoteReason: string;
  demoteReason: string;
  /** Олон барааг нэг дор бүртгэхэд алдаа нь аль бараа болохыг хэлнэ. */
  nameOf?: (roundId: string) => string;
};

/**
 * Сонголт бүрийн ирсэн нийт тоог тавьж, зөрүүг захиалсан дарааллаар хуваарилна. Дуудагч нь багцын ирэлт (`lockBatchArrival`) ба захиалгуудыг
 * түгжсэн байна. Нэг мөр нь болохгүй бол алдаа шиднэ: transaction бүтнээрээ буцна.
 */
export async function applyArrivals(tx: Prisma.TransactionClient, lines: ApplyLine[], opts: ApplyOpts) {
  const { actor, now } = opts, roundIds = [...new Set(lines.map((line) => line.roundId))];
  const labelOf = (line: ApplyLine) => (opts.nameOf ? [`«${opts.nameOf(line.roundId)}»`, ...Object.values(line.selections)].join(' ') : formatSelectionsLabel(line.selections));
  // Үнийг түгжээний дараа уншина: зэрэг үнэ зассан бол шинэ үнээр нь.
  const roundOf = new Map((await tx.productRound.findMany({ where: { id: { in: roundIds } }, select: { id: true, cargoFee: true, cargoFees: { select: { skuKey: true, cargoFee: true } } } })).map((round) => [round.id, round]));

  const items = await tx.orderItem.findMany({
    where: {
      roundId: { in: lines.map((l) => l.roundId) },
      cancelledAt: null,
      order: eligibleOrderWhere(),
    },
    select: {
      id: true,
      orderId: true,
      roundId: true,
      qty: true,
      arrivedQty: true,
      arrivedAt: true,
      handedOverAt: true,
      handedOverQty: true,
      selections: true,
      size: true,
      color: true,
      order: {
        select: {
          id: true,
          status: true,
          code: true,
          createdAt: true,
          subtotal: true,
          paidAmount: true,
          refundedAmount: true,
          leasingFee: true,
          shopPaidAmount: true,
        },
      },
    },
  });

  type Row = (typeof items)[number];
  const byVariant = new Map<string, Row[]>();
  const out = await qtyWithCourier(tx, { roundId: { in: lines.map((line) => line.roundId) } });
  /** Агуулахаас гарсан: олгосон эсвэл жолоочид байгаа. Ирсэн тоог үүнээс доош буулгахгүй. */
  const goneQtyOf = (item: Row) => handedQtyOf(item) + (out.get(item.id) ?? 0);
  for (const row of items) {
    const counted = countedQtyOf(row);
    if (counted === 0) continue;
    const item = { ...row, qty: counted };
    const key = `${item.roundId}\0${variantKey(itemSelections(item))}`;
    const list = byVariant.get(key) ?? [];
    list.push(item);
    byVariant.set(key, list);
  }

  const toLine = (row: Row): WaitingLine => ({
    id: row.id,
    orderId: row.orderId,
    orderCode: row.order.code,
    qty: row.qty,
    arrivedQty: row.arrivedQty,
    handedOverQty: goneQtyOf(row),
    orderCreatedAt: row.order.createdAt,
  });

  if (opts.expected && opts.expected.length > 0) {
    for (const line of lines) {
      const key = `${line.roundId}\0${variantKey(line.selections)}`;
      const pool = byVariant.get(key) ?? [];
      const current = pool.reduce((s, i) => s + accountedQtyOf(i), 0);
      const expected = opts.expected.find(
        (row) =>
          row.roundId === line.roundId && variantKey(row.selections) === variantKey(line.selections),
      );
      if (!expected || expected.arrivedQty !== current) {
        throw conflict(`${opts.nameOf ? `${labelOf(line)}: энэ` : 'Энэ'} хооронд ирэлт бүртгэгдсэн: одоо ${current} ирсэн байна. Дахин шалгана уу.`, {
          code: 'ARRIVAL_CHANGED',
          roundId: line.roundId,
          selections: line.selections,
          expected: expected?.arrivedQty ?? null,
          current,
        });
      }
    }
  }

  let allocated = 0;
  let released = 0;
  let unused = 0;
  const arrivedOrderIds = new Set<string>();
  const maybeDemote = new Set<string>();
  const waveLines: {
    roundId: string;
    selections: Record<string, string>;
    addQty: number;
    arrivedQty: number;
  }[] = [];
  const writes: ArrivalWrite[] = [];
  const releases: { orderItemId: string; qty: number }[] = [];
  const waveAllocations: { orderCode: string; add: number; selections: Record<string, string> }[] = [];

  for (const line of lines) {
    const key = `${line.roundId}\0${variantKey(line.selections)}`;
    const pool = byVariant.get(key) ?? [];
    const ordered = pool.reduce((s, i) => s + i.qty, 0);
    const current = pool.reduce((s, i) => s + accountedQtyOf(i), 0);
    const locked = pool.reduce((s, i) => s + goneQtyOf(i), 0);
    if (line.arrivedQty < locked) {
      throw conflict(
        `${labelOf(line)}: ${locked} ш хүлээлгэн өгсөн эсвэл жолоочид өгсөн тул ${line.arrivedQty} болгож болохгүй.`,
      );
    }
    if (line.arrivedQty > ordered) {
      const extra = line.arrivedQty - ordered;
      const noted = (opts.notes ?? [])
        .filter(
          (note) =>
            note.kind === 'EXCESS' &&
            note.roundId === line.roundId &&
            variantKey(note.selections) === variantKey(line.selections),
        )
        .reduce((sum, note) => sum + note.qty, 0);
      if (noted < extra) {
        throw badRequest(
          opts.nameOf
            ? `${labelOf(line)}: захиалснаас ${extra} ш илүү байна. Илүү ирснийг барааны «…» дотор тэмдэглэнэ.`
            : `${labelOf(line)}: захиалснаас ${extra} ш илүү. Илүү тоо борлуулах үлдэгдэлд нэмэгдэхгүй — зөрүүгээр бүртгэнэ.`,
        );
      }
    }
    const target = Math.min(ordered, line.arrivedQty);
    if (line.arrivedQty > ordered) unused += line.arrivedQty - ordered;
    const delta = target - current;
    if (delta !== 0) {
      waveLines.push({
        roundId: line.roundId,
        selections: line.selections,
        addQty: delta,
        arrivedQty: target,
      });
    }
    if (delta === 0) continue;
    if (delta < 0 && !opts.reason?.trim()) {
      throw badRequest('Ирсэн тоог багасгахдаа шалтгаан бичнэ.');
    }

    if (delta > 0) {
      const waiting = pool.filter((i) => accountedQtyOf(i) < i.qty).map(toLine);
      const { allocations, unused: leftover } = allocateFifo(waiting, delta);
      unused += leftover;
      writes.push({
        roundId: line.roundId, selections: line.selections, cargoFee: line.cargoFee ?? unitCargoFee(roundOf.get(line.roundId), line.selections),
        allocations: allocations.map((row) => ({ orderItemId: row.id, qty: row.add })),
      });
      for (const row of allocations) {
        allocated += row.add;
        const item = pool.find((p) => p.id === row.id);
        if (item) item.arrivedQty += row.add;
        await tx.orderItem.update({
          where: { id: row.id },
          data: {
            arrivedQty: item?.arrivedQty ?? row.add,
            ...(row.fullyArrived ? { arrivedAt: now } : {}),
          },
        });
        arrivedOrderIds.add(row.orderId);
        waveAllocations.push({
          orderCode: row.orderCode ?? row.orderId,
          add: row.add,
          selections: line.selections,
        });
      }
    } else {
      const unlocked = pool.filter((i) => arrivedQtyOf(i) > goneQtyOf(i)).map(toLine);
      const { changes, shortfall } = deallocateLifo(unlocked, -delta);
      if (shortfall > 0) {
        throw conflict(
          `${labelOf(line)}: ${shortfall} ш аль хэдийн өгсөн тул багасгах боломжгүй.`,
        );
      }
      for (const row of changes) {
        released += -row.add;
        releases.push({ orderItemId: row.id, qty: -row.add });
        const item = pool.find((p) => p.id === row.id);
        if (item) item.arrivedQty += row.add;
        const nextQty = item?.arrivedQty ?? 0;
        await tx.orderItem.update({
          where: { id: row.id },
          data: {
            arrivedQty: nextQty,
            arrivedAt: row.fullyArrived ? item?.arrivedAt ?? now : null,
          },
        });
        maybeDemote.add(row.orderId);
      }
    }
  }

  const { groupId } = await recordArrivals(tx, writes, { actor, now });
  await releaseArrivals(tx, releases, { waiting: true, now, undoneBy: actor });
  // Багцаас хассан байсан захиалганд бараа нь ирлээ: цаашид бусадтай ижил.
  if (arrivedOrderIds.size > 0) await tx.order.updateMany({ where: { id: { in: [...arrivedOrderIds] }, batchOmittedAt: { not: null } }, data: { batchOmittedAt: null } });

  const promoted = await promoteOrdersToArrived(tx, [...arrivedOrderIds], actor, opts.promoteReason, now);
  const reverted = await demoteOrdersMissingArrival(tx, [...maybeDemote], actor, opts.demoteReason);
  await settleArrivals(tx, [...arrivedOrderIds], [...maybeDemote], now);

  return { groupId, allocated, released, unused, ordersArrived: promoted, ordersReverted: reverted, orderIds: [...arrivedOrderIds], lines: waveLines, allocations: waveAllocations };
}

/** Ирсэн тоо нь хөдөлсөн захиалгуудын хүргэлт, хураамж, дүн. Карго ирсэн ширхгээр нэмэгдэж, буцаасан ширхгийнх хасагдана. */
export async function settleArrivals(tx: Prisma.TransactionClient, added: string[], lowered: string[], now: Date): Promise<void> {
  const touched = [...new Set([...added, ...lowered])];
  await syncDeliveriesWithArrivals(tx, touched);
  await lowerStorageFees(tx, lowered, now);
  await recalcOrdersTotals(tx, touched);
}

export async function registerBatchArrivals(
  batchId: string,
  lines: RegisterArrivalLine[],
  actor: string,
  now = new Date(),
  opts: RegisterArrivalOpts = {},
): Promise<RegisterArrivalResult> {
  if (lines.length === 0) throw badRequest('Ирсэн тоо оруулна уу.');

  return lockedTransaction(async (tx) => {
    await lockBatchArrival(tx, batchId);
    const batch = await tx.batch.findFirst({
      where: { id: batchId, deletedAt: null },
      include: { rounds: { where: { deletedAt: null }, select: { id: true } } },
    });
    if (!batch) throw notFound('Ачаа олдсонгүй.');
    if (batch.rounds.length === 0) {
      throw conflict('Холбоос дутуу. Тойрог холбохгүйгээр ирэлт бүртгэхгүй.');
    }
    const roundIds = new Set(batch.rounds.map((r) => r.id));
    for (const line of lines) {
      if (!roundIds.has(line.roundId)) {
        throw badRequest('Ачаанд байхгүй бараа байна.', { roundId: line.roundId });
      }
      if (line.arrivedQty < 0) throw badRequest('Ирсэн тоо сөрөг байж болохгүй.');
    }

    if (opts.seen?.length) {
      const totals = await summarizeRoundArrivals(tx, [...new Set(opts.seen.map((row) => row.roundId))]);
      for (const row of opts.seen) {
        const current = totals.get(row.roundId)?.find((variant) => variant.key === variantKey(row.selections))?.arrivedQty ?? 0;
        if (current !== row.arrivedQty) {
          throw conflict(`Өөр ажилтан энэ хооронд тоог өөрчилсөн: одоо ${current} ирсэн байна. Шалгаад дахин хадгална уу.`, {
            code: 'ARRIVAL_CHANGED', roundId: row.roundId, selections: row.selections, seen: row.arrivedQty, current,
          });
        }
      }
    }

    // Хүлээлгэн өгөх/цуцлахтай зэрэгцвэл шинэ төлөвийг нь уншиж тооцно.
    await lockOrdersOfRounds(tx, lines.map((line) => line.roundId));
    const { allocated, released, unused, ordersArrived, ordersReverted, lines: waveLines, allocations } = await applyArrivals(tx, lines, {
      actor, now, expected: opts.expected, notes: opts.notes, reason: opts.reason,
      promoteReason: 'Ирсэн бараа бүртгэв', demoteReason: 'Ирсэн тоог зассан',
    });

    await writeArrivalNotes(tx, batch.id, actor, opts.notes);

    await audit(
      {
        actor,
        action: 'BATCH_ARRIVAL',
        entity: 'Batch',
        entityId: batch.id,
        after: {
          mode: opts.expected?.length ? 'add' : released > 0 ? 'correct' : 'add',
          allocated,
          released,
          unused,
          reason: opts.reason ?? null,
          ordersArrived: ordersArrived.length,
          ordersReverted: ordersReverted.length,
          lines: waveLines.length
            ? waveLines
            : lines.map((l) => ({
                roundId: l.roundId,
                selections: l.selections,
                addQty: 0,
                arrivedQty: l.arrivedQty,
              })),
          allocations,
        },
      },
      tx,
    );

    return { allocated, released, unused, ordersArrived, ordersReverted };
  });
}

/** Гаргалтуудын бүх захиалга. Багцын ирэлтийн түгжээний дараа, гаргалтынхаас өмнө. */
export async function lockOrdersOfRounds(tx: Prisma.TransactionClient, roundIds: string[]): Promise<void> {
  const orders = await tx.order.findMany({ where: { items: { some: { roundId: { in: roundIds } } } }, select: { id: true } });
  await lockOrders(tx, orders.map((order) => order.id));
}

async function writeArrivalNotes(
  tx: Prisma.TransactionClient,
  batchId: string,
  actor: string,
  notes: ArrivalNoteInput[] | undefined,
) {
  if (!notes?.length) return;
  for (const note of notes) {
    if (note.qty <= 0) throw badRequest('Зөрүүний тоо 0-ээс их байна.');
    if (note.kind !== 'DAMAGED' && note.kind !== 'SHORT' && note.kind !== 'EXCESS') {
      throw badRequest('Зөрүүний төрөл буруу.');
    }
    await tx.batchArrivalNote.create({
      data: {
        batchId,
        roundId: note.roundId,
        skuKey: skuKeyOf(note.selections),
        selections: note.selections,
        kind: note.kind,
        qty: note.qty,
        note: note.note.trim().slice(0, 300),
        actor,
      },
    });
  }
}

export type ArrivalAddLine = {
  roundId: string;
  selections: Record<string, string>;
  addQty: number;
};

export type ArrivalPreviewOrder = {
  orderId: string;
  code: string;
  /** Хүний нэр: дэлгэцэд кодын оронд гарна. */
  name: string;
  add: number;
  remainingAfter: number;
  fullyArrived: boolean;
};

export type ArrivalPreviewLine = {
  roundId: string;
  selections: Record<string, string>;
  label: string;
  currentArrived: number;
  orderedQty: number;
  addQty: number;
  allocations: ArrivalPreviewOrder[];
  stillWaiting: { orderId: string; code: string; name: string; remaining: number }[];
};

type ArrivedCount = { roundId: string; selections: Record<string, string>; arrivedQty: number };

/** `seen` — ажилтны баталсан хуваарилалтын тоо. Зөрвөл хариу нь тасарсан хүсэлт, эсвэл өөр ажилтан түрүүлж бүртгэсэн. */
export async function previewBatchArrivalAdds(batchId: string, lines: ArrivalAddLine[], seen: ArrivedCount[] = []) {
  if (lines.length === 0) throw badRequest('Энэ удаа ирсэн тоо оруулна уу.');
  const batch = await prisma.batch.findFirst({
    where: { id: batchId, deletedAt: null },
    include: { rounds: { where: { deletedAt: null }, select: { id: true } } },
  });
  if (!batch) throw notFound('Ачаа олдсонгүй.');
  if (batch.rounds.length === 0) {
    throw conflict('Холбоос дутуу. Тойрог холбохгүйгээр ирэлт бүртгэхгүй.');
  }
  const roundIds = new Set(batch.rounds.map((r) => r.id));
  for (const line of lines) {
    if (!roundIds.has(line.roundId)) throw badRequest('Ачаанд байхгүй бараа байна.');
    if (!Number.isInteger(line.addQty) || line.addQty < 0) {
      throw badRequest('Энэ удаа ирсэн тоо сөрөг байж болохгүй.');
    }
  }

  const items = await prisma.orderItem.findMany({
    where: {
      roundId: { in: lines.map((l) => l.roundId) },
      cancelledAt: null,
      order: eligibleOrderWhere(),
    },
    select: {
      id: true,
      roundId: true,
      qty: true,
      arrivedQty: true,
      handedOverAt: true,
      handedOverQty: true,
      selections: true,
      size: true,
      color: true,
      order: {
        select: {
          id: true,
          status: true,
          code: true,
          createdAt: true,
          subtotal: true,
          paidAmount: true,
          refundedAmount: true,
          leasingFee: true,
          shopPaidAmount: true,
          customer: { select: { name: true, phone: true } },
        },
      },
    },
  });

  const preview: ArrivalPreviewLine[] = [];
  const expected: ArrivedCount[] = [];

  for (const line of lines) {
    if (line.addQty === 0) continue;
    const pool = items
      .filter((item) => item.roundId === line.roundId && variantKey(itemSelections(item)) === variantKey(line.selections) && countedQtyOf(item) > 0)
      .map((item) => ({ ...item, qty: countedQtyOf(item) }));
    const orderedQty = pool.reduce((s, i) => s + i.qty, 0);
    const currentArrived = pool.reduce((s, i) => s + accountedQtyOf(i), 0);
    const missing = Math.max(0, orderedQty - currentArrived);
    const before = seen.find((row) => row.roundId === line.roundId && variantKey(row.selections) === variantKey(line.selections));
    if (before && before.arrivedQty !== currentArrived) {
      throw conflict(`Энэ хооронд ирэлт бүртгэгдсэн: одоо ${currentArrived} ирсэн, ${missing} дутуу байна. Дахин шалгана уу.`, {
        code: 'ARRIVAL_CHANGED', roundId: line.roundId, selections: line.selections, seen: before.arrivedQty, current: currentArrived,
      });
    }
    if (line.addQty > missing) {
      const label = Object.keys(line.selections).length > 0 ? `${formatSelectionsLabel(line.selections)}: ` : '';
      throw badRequest(`${label}захиалснаас илүү тоо хуваарилагдахгүй. Одоо ${missing} ш дутуу байна.`);
    }
    const waiting = pool
      .filter((i) => accountedQtyOf(i) < i.qty)
      .map((i) => ({
        id: i.id,
        orderId: i.order.id,
        orderCode: i.order.code,
        qty: i.qty,
        arrivedQty: i.arrivedQty,
        orderCreatedAt: i.order.createdAt,
      }));
    const { allocations } = allocateFifo(waiting, line.addQty);
    /** Хэнд очихыг нэрээр нь: дотоод код гарахгүй. */
    const nameOf = new Map(pool.map((i) => [i.order.id, i.order.customer.name?.trim() || i.order.customer.phone || 'Нэргүй']));
    const remainingById = new Map(waiting.map((w) => [w.orderId, w.qty - w.arrivedQty]));
    for (const row of allocations) {
      remainingById.set(row.orderId, (remainingById.get(row.orderId) ?? 0) - row.add);
    }
    preview.push({
      roundId: line.roundId,
      selections: line.selections,
      label: formatSelectionsLabel(line.selections),
      currentArrived,
      orderedQty,
      addQty: line.addQty,
      allocations: allocations.map((row) => ({
        orderId: row.orderId,
        code: row.orderCode ?? row.orderId,
        name: nameOf.get(row.orderId) ?? 'Нэргүй',
        add: row.add,
        remainingAfter: remainingById.get(row.orderId) ?? 0,
        fullyArrived: row.fullyArrived,
      })),
      stillWaiting: [...remainingById.entries()]
        .filter(([, remaining]) => remaining > 0)
        .map(([orderId, remaining]) => {
          const item = waiting.find((w) => w.orderId === orderId);
          return { orderId, code: item?.orderCode ?? orderId, name: nameOf.get(orderId) ?? 'Нэргүй', remaining };
        }),
    });
    expected.push({ roundId: line.roundId, selections: line.selections, arrivedQty: currentArrived });
  }

  return {
    fifoNote: 'Түрүүлж захиалсан захиалгад эхлээд хуваарилна. Энэ дарааллыг өөрчлөхгүй.',
    lines: preview,
    expected,
  };
}

export async function confirmBatchArrivalAdds(
  batchId: string,
  input: {
    lines: ArrivalAddLine[];
    expected: { roundId: string; selections: Record<string, string>; arrivedQty: number }[];
    notes?: ArrivalNoteInput[];
  },
  actor: string,
) {
  const preview = await previewBatchArrivalAdds(batchId, input.lines, input.expected);
  const setLines: RegisterArrivalLine[] = preview.lines.map((line) => ({
    roundId: line.roundId,
    selections: line.selections,
    arrivedQty: line.currentArrived + line.addQty,
  }));
  return registerBatchArrivals(batchId, setLines, actor, new Date(), {
    expected: input.expected,
    notes: input.notes,
  });
}
