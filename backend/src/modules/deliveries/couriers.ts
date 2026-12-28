import type { Courier, Prisma } from '@prisma/client';
import { byName, compareNames } from '../../lib/alphabet.js';
import { audit } from '../../lib/audit.js';
import { startOfUbDay } from '../../lib/date.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { AIMAGS, aimagStoredName, areaOf, storedNamesOf } from '../../lib/locations.js';
import { prisma } from '../../prisma.js';
import { districtNames, getSettings } from '../../services/settings.js';
import { deliveriesToPrepare, OPEN_DELIVERY, WITH_COURIER } from './withCourier.js';

/**
 * Хүргэгч, хариуцах дүүрэг/аймаг, хүргэлт хэнд оногдох. Бүх дүрэм энд.
 *
 * Хүргэлт үүсгэх, дахин нээх нь хуваарийг дундын түгжээтэй уншина, хуваарь солих нь ганцаараа барина: хэрэглэгч сонгож байх
 * агшинд админ хуваарь солиход хүргэлт хуучин хүргэгч дээр үлдэхгүй. Түгжээг гүйлгээний эхэнд, `Delivery`-д хүрэхээс өмнө авна.
 */
type Tx = Prisma.TransactionClient;
const LOCK = 'courier-areas';
export const readAreas = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtext(${LOCK}))`;
const changeAreas = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${LOCK}))`;

const OPEN = OPEN_DELIVERY;
/** Дүүргийн хуваарийг дагадаг: гараар сонгосон, өмнө нэрийг нь бичсэн хүргэлт дагахгүй. */
const FOLLOWS = { courierManual: false, OR: [{ courierId: { not: null } }, { courierName: null }, { courierName: '' }] } satisfies Prisma.DeliveryWhereInput;
/** Өчигдөр ба түүнээс өмнөх, хүргэгдээгүй. */
export const overdueWhere = (now = new Date()) => ({ ...OPEN, scheduledDay: { lt: startOfUbDay(now) } }) satisfies Prisma.DeliveryWhereInput;

const assigned = (courier: Pick<Courier, 'id' | 'name'> | null | undefined) => ({
  courierId: courier?.id ?? null, courierName: courier?.name ?? null, courierManual: false,
  status: courier ? ('ASSIGNED' as const) : ('PENDING' as const),
});

/** Дүүргийнх нь хүргэгчээр. `readAreas`-ийн дараа дуудна. */
export async function byDistrict(tx: Tx, district: string) {
  const area = await tx.courierArea.findUnique({ where: { place: areaOf(district) }, select: { courier: { select: { id: true, name: true, isActive: true } } } });
  return assigned(area?.courier.isActive ? area.courier : null);
}

/** Ажилтны гараар сонгосон хүргэгч. */
export async function byHand(tx: Tx, courierId: string) {
  const courier = await tx.courier.findUnique({ where: { id: courierId } });
  if (!courier) throw badRequest('Хүргэгч олдсонгүй.');
  if (!courier.isActive) throw conflict(`${courier.name} идэвхгүй байна. Өөр хүргэгч сонгоно уу.`);
  return { ...assigned(courier), courierManual: true };
}

const allPlaces = async () => ({ city: districtNames(await getSettings()).sort(compareNames), aimag: AIMAGS.map(aimagStoredName) });

export async function listCouriers() {
  const waitingIds = { id: { in: await deliveriesToPrepare(prisma) } };
  const [rows, open, away, free, places] = await Promise.all([
    prisma.courier.findMany({ include: { areas: { select: { place: true } } } }),
    prisma.delivery.groupBy({ by: ['courierId'], where: { ...waitingIds, courierId: { not: null } }, _count: true }),
    prisma.deliveryTrip.groupBy({ by: ['courierId'], where: { ...WITH_COURIER, courierId: { not: null } }, _count: true }),
    prisma.delivery.groupBy({ by: ['district'], where: { ...waitingIds, courierId: null, OR: [{ courierName: null }, { courierName: '' }] }, _count: true }),
    allPlaces(),
  ]);
  const count = new Map(open.map((row) => [row.courierId, row._count])), out = new Map(away.map((row) => [row.courierId, row._count]));
  const waiting = new Map<string, number>();
  for (const row of free) waiting.set(areaOf(row.district), (waiting.get(areaOf(row.district)) ?? 0) + row._count);
  const taken = new Set(rows.flatMap((row) => row.areas.map((area) => area.place)));
  const order = [...places.city, ...places.aimag];
  const at = (place: string) => (order.includes(place) ? order.indexOf(place) : order.length);
  return {
    couriers: rows.sort(byName).map((row) => ({
      id: row.id, name: row.name, phone: row.phone, isActive: row.isActive,
      areas: row.areas.map((area) => area.place).sort((a, b) => at(a) - at(b)), open: count.get(row.id) ?? 0,
      /** Жолоочид өгсөн, хүргээгүй: дүүрэг солигдсон ч түүн дээр үлдэнэ. */
      out: out.get(row.id) ?? 0,
    })),
    places,
    /** Хүргэгчгүй дүүрэг, аймаг, тэнд хүлээж байгаа хүргэлтийн тоо. */
    unassigned: [...new Set([...order, ...waiting.keys()])].filter((place) => !taken.has(place) || waiting.has(place)).map((place) => ({ place, open: waiting.get(place) ?? 0 })),
  };
}

type Who = { id: string; name: string } | null;
export type AreaPlan = {
  /** Хүргэгч нь солигдох газрууд. */
  changes: { place: string; from: Who; to: Who; deliveries: number }[];
  /** Идэвхгүй болгох үед: гараар түүнд өгсөн, өөр хуваарийн дагуу шилжих хүргэлт. */
  chosen: number;
  /** Шилжих нийт хүргэлт. */
  total: number;
  /** Энэ газруудад гараар сонгосноороо үлдэх хүргэлт. */
  staying: number;
};

/** `places` — энэ хүргэгчийн шинэ бүрэн жагсаалт. `leaving` — идэвхгүй болж байна. */
async function planOf(tx: Tx, courier: Courier, places: string[], leaving: boolean): Promise<AreaPlan> {
  const areas = await tx.courierArea.findMany({ select: { place: true, courier: { select: { id: true, name: true } } } });
  const now = new Map(areas.map((area) => [area.place, area.courier])), next = new Set(places), me = { id: courier.id, name: courier.name };
  const moved = [
    ...places.filter((place) => now.get(place)?.id !== courier.id).map((place) => ({ place, from: now.get(place) ?? null, to: me as Who })),
    ...areas.filter((area) => area.courier.id === courier.id && !next.has(area.place)).map(({ place }) => ({ place, from: me as Who, to: null as Who })),
  ];
  const names = moved.flatMap((row) => storedNamesOf(row.place)), waiting = { id: { in: await deliveriesToPrepare(tx) } };
  const [open, chosen, staying] = await Promise.all([
    tx.delivery.groupBy({ by: ['district'], where: { AND: [waiting, FOLLOWS, { district: { in: names } }] }, _count: true }),
    leaving ? tx.delivery.count({ where: { ...waiting, courierId: courier.id, courierManual: true } }) : 0,
    tx.delivery.count({ where: { AND: [waiting, { NOT: FOLLOWS }, { district: { in: names } }, ...(leaving ? [{ NOT: { courierId: courier.id, courierManual: true } }] : [])] } }),
  ]);
  const count = new Map<string, number>();
  for (const row of open) count.set(areaOf(row.district), (count.get(areaOf(row.district)) ?? 0) + row._count);
  const changes = moved.map((row) => ({ ...row, deliveries: count.get(row.place) ?? 0 }));
  return { changes, chosen, total: chosen + changes.reduce((sum, row) => sum + row.deliveries, 0), staying };
}

async function checkedPlaces(places: string[]): Promise<string[]> {
  // Тохиргооноос хассан дүүрэг өмнө нь оноогдсон байж болно: түүнээс болж бусад нь хадгалагдахгүй болохгүй.
  const known = await allPlaces(), kept = await prisma.courierArea.findMany({ select: { place: true } });
  const all = new Set([...known.city, ...known.aimag, ...kept.map((area) => area.place)]);
  const wrong = places.find((place) => !all.has(place));
  if (wrong) throw badRequest(`«${wrong}» гэсэн дүүрэг, аймаг байхгүй.`);
  return [...new Set(places)];
}

const found = async (tx: Tx, id: string): Promise<Courier> => {
  const courier = await tx.courier.findUnique({ where: { id } });
  if (!courier) throw notFound('Хүргэгч олдсонгүй.');
  return courier;
};

/** Юу ч өөрчлөхгүй: хэдэн хүргэлт шилжихийг хэлнэ. */
export async function previewAreas(id: string, input: { places: string[] } | { leaving: true }): Promise<AreaPlan> {
  const places = 'places' in input ? await checkedPlaces(input.places) : [];
  return prisma.$transaction(async (tx) => planOf(tx, await found(tx, id), places, 'leaving' in input));
}

/** Дэлгэцэнд хараад баталсан тоо энэ хооронд өөрчлөгдсөн бол хийхгүй, шинэ тоогоор дахин асуулгана. */
function assertSeen(plan: AreaPlan, expected: number): void {
  if (plan.total !== expected) throw conflict(`Шилжих хүргэлт ${plan.total} болж өөрчлөгдлөө. Шалгаад дахин баталгаажуулна уу.`, { code: 'MOVES_CHANGED', plan });
}

async function applyPlan(tx: Tx, courier: Courier, plan: AreaPlan, leaving: boolean): Promise<void> {
  for (const { place, to } of plan.changes) {
    if (to) await tx.courierArea.upsert({ where: { place }, create: { place, courierId: to.id }, update: { courierId: to.id } });
    else await tx.courierArea.delete({ where: { place } });
    await tx.delivery.updateMany({ where: { AND: [OPEN, FOLLOWS, { district: { in: storedNamesOf(place) } }] }, data: assigned(to) });
  }
  if (!leaving) return;
  // Гараар түүнд өгсөн хүргэлт эзэнгүй үлдэхгүй: дүүргийнхээ хүргэгчид, байхгүй бол «Хуваарилаагүй».
  for (const row of await tx.delivery.findMany({ where: { ...OPEN, courierId: courier.id }, select: { id: true, district: true } })) {
    await tx.delivery.update({ where: { id: row.id }, data: await byDistrict(tx, row.district) });
  }
}

const summary = (plan: AreaPlan) => ({ areas: plan.changes.map(({ place, from, to, deliveries }) => ({ place, from: from?.name ?? null, to: to?.name ?? null, deliveries })), moved: plan.total });

export async function setAreas(id: string, wanted: string[], expected: number, actor: string): Promise<void> {
  const places = await checkedPlaces(wanted);
  await prisma.$transaction(async (tx) => {
    await changeAreas(tx);
    const courier = await found(tx, id);
    if (!courier.isActive) throw conflict(`${courier.name} идэвхгүй байна. Эхлээд идэвхжүүлнэ үү.`);
    const plan = await planOf(tx, courier, places, false);
    assertSeen(plan, expected);
    if (plan.changes.length === 0) return;
    await applyPlan(tx, courier, plan, false);
    await audit({ actor, action: 'ASSIGN_AREAS', entity: 'Courier', entityId: id, after: { name: courier.name, ...summary(plan) } }, tx);
  }, { timeout: 15_000 });
}

/** Идэвхтэй хоёр хүргэгч ижил нэртэй бол жагсаалт, хэвлэлт, түүхэнд ялгагдахгүй. */
async function assertFreeName(tx: Tx, name: string, except?: string): Promise<void> {
  const others = await tx.courier.findMany({ where: { isActive: true, ...(except && { id: { not: except } }) }, select: { name: true } });
  if (others.some((row) => row.name.toLocaleLowerCase('mn') === name.toLocaleLowerCase('mn'))) throw conflict(`«${name}» нэртэй хүргэгч аль хэдийн байна. Овгийн эхний үсгээр нь ялгана уу.`);
}

export async function createCourier(input: { name: string; phone: string }, actor: string): Promise<Courier> {
  return prisma.$transaction(async (tx) => {
    await changeAreas(tx);
    await assertFreeName(tx, input.name);
    const courier = await tx.courier.create({ data: input });
    await audit({ actor, action: 'CREATE', entity: 'Courier', entityId: courier.id, after: { name: courier.name, phone: courier.phone } }, tx);
    return courier;
  });
}

export async function updateCourier(id: string, input: { name?: string; phone?: string; isActive?: boolean; expected?: number }, actor: string): Promise<Courier> {
  return prisma.$transaction(async (tx) => {
    await changeAreas(tx);
    const before = await found(tx, id);
    const leaving = input.isActive === false && before.isActive, coming = input.isActive === true && !before.isActive;
    const name = input.name ?? before.name;
    if ((name !== before.name && before.isActive) || coming) await assertFreeName(tx, name, id);
    let moved = {};
    if (leaving) {
      const plan = await planOf(tx, before, [], true);
      assertSeen(plan, input.expected ?? 0);
      await tx.courier.update({ where: { id }, data: { isActive: false } });
      await applyPlan(tx, before, plan, true);
      moved = summary(plan);
    }
    const after = await tx.courier.update({ where: { id }, data: { name, phone: input.phone, isActive: input.isActive } });
    // Хүргэгдсэн хүргэлтэд тэр үеийн нэр нь үлдэнэ.
    if (name !== before.name) await tx.delivery.updateMany({ where: { courierId: id, status: { not: 'DELIVERED' } }, data: { courierName: name } });
    if (name !== before.name) await tx.deliveryTrip.updateMany({ where: { courierId: id, ...WITH_COURIER }, data: { courierName: name } });
    const seen = (row: Courier) => ({ name: row.name, phone: row.phone, isActive: row.isActive });
    await audit({ actor, action: 'UPDATE', entity: 'Courier', entityId: id, before: seen(before), after: { ...seen(after), ...moved } }, tx);
    return after;
  }, { timeout: 15_000 });
}
