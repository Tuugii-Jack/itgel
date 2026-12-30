import { dayLabel, dayTimeLabel } from "@/lib/format";
import { orderNames } from "@/lib/orderName";
import type { ArrivedOrder, Fulfilment } from "@/types";

/** «Бүгдийг нэг дор авах» хуудасны дүрэм. Дүнг сервер захиалга бүрээр хоёр аргаар бодож өгдөг, энд зөвхөн нийлүүлнэ. React-гүй, тестлэгдэнэ. */
export type CollectMode = "new" | "change";
export type Place = { district: string | null; khoroo: string; address: string };

const linesOf = (orders: readonly ArrivedOrder[]) => orders.flatMap((order) => order.lines);

/** Нээхэд юу сонгогдсон байх вэ: арга сонгоогүй бүх бараа. Солихоор орсон, эсвэл бүгд нь сонгочихсон бол өмнө сонгосон нь. */
export function startingPick(orders: readonly ArrivedOrder[], mode: CollectMode): Set<string> {
  const lines = linesOf(orders), fresh = lines.filter((line) => !line.method), chosen = lines.filter((line) => line.method);
  const first = mode === "change" && chosen.length > 0 ? chosen : fresh.length > 0 ? fresh : chosen;
  return new Set(first.map((line) => line.id));
}

/** Дахин ачаалсны дараа: алга болсон, эсвэл өөр төхөөрөмжөөс арга нь солигдсон мөр сонгогдсон хэвээр үлдэхгүй. */
export function keepPicked(before: readonly ArrivedOrder[], after: readonly ArrivedOrder[], picked: ReadonlySet<string>): Set<string> {
  const seen = new Map(linesOf(before).map((line) => [line.id, line.method]));
  return new Set(linesOf(after).filter((line) => picked.has(line.id) && seen.get(line.id) === line.method).map((line) => line.id));
}

const touches = (order: ArrivedOrder, picked: ReadonlySet<string>) => order.lines.some((line) => picked.has(line.id));

/** Нэг захиалгын төлөх дүн. `due` нь бүх мөрийг тэр аргаар авбал: сонгоогүй мөрийн хураамж өөрийнхөө аргаар үлдэнэ. */
function sumOf(order: ArrivedOrder, picked: ReadonlySet<string>, type: Fulfilment) {
  const rest = order.lines.filter((line) => !picked.has(line.id)), other = (method: boolean) => rest.filter((line) => (line.method === "DELIVERY") === method).reduce((sum, line) => sum + line.storage, 0);
  const total = Math.max(0, order.due[type] + (type === "DELIVERY" ? other(false) : -other(true)));
  const storage = Math.min(total, order.lines.filter((line) => (picked.has(line.id) ? type : line.method) !== "DELIVERY").reduce((sum, line) => sum + line.storage, 0));
  const goods = Math.min(total - storage, order.goodsDue);
  return { total, storage, goods, cargo: total - storage - goods };
}

export function collectSum(orders: readonly ArrivedOrder[], picked: ReadonlySet<string>, type: Fulfilment) {
  const sum = { total: 0, storage: 0, goods: 0, cargo: 0, /** Лизингийн дансанд, тусдаа QR-аар. */ leasing: 0, /** Сонгоогүй, хамт ирсэн барааных нь карго ч орсон. Ирээгүй барааных хэзээ ч орохгүй. */ whole: false };
  for (const order of orders.filter((row) => touches(row, picked))) {
    const one = sumOf(order, picked, type);
    sum.total += one.total; sum.storage += one.storage; sum.goods += one.goods; sum.cargo += one.cargo;
    if (order.account === "LEASING") sum.leasing += one.total;
    if (one.cargo > order.lines.filter((line) => picked.has(line.id)).reduce((cargo, line) => cargo + line.cargo, 0)) sum.whole = true;
  }
  return sum;
}

/** Захиалга нэг хүргэлтийн хаягтай: шинэ хаяг бичвэл сонгоогүй, бэлдэж байгаа бараа ч тийш очно. Ижил хаяг бол хоосон. */
export function movedAlong(orders: readonly ArrivedOrder[], picked: ReadonlySet<string>, place: Place): string[] {
  const same = ({ place: now }: ArrivedOrder) => !now || (now.district === place.district && (now.khoroo ?? "") === place.khoroo.trim() && (now.addressText ?? "") === place.address.trim());
  return orders.filter((order) => touches(order, picked) && !same(order)).flatMap((order) => order.preparing.filter((item) => !picked.has(item.id)).map((item) => item.name));
}

/** Мөр бүр дээрх захиалсан өдөр. Ижил бараатай, ижил өдрийн захиалгууд цагаараа ялгагдана. Ганц захиалга бол хэрэггүй. */
export function orderedDays(orders: readonly ArrivedOrder[]): ReadonlyMap<string, string> {
  if (orders.length < 2) return new Map();
  const named = orders.map((order) => ({ code: order.code, createdAt: order.createdAt, items: order.lines })), names = orderNames(named);
  return new Map(named.map((order) => [order.code, `${names.get(order.code)!.endsWith(dayTimeLabel(order.createdAt)) ? dayTimeLabel(order.createdAt) : dayLabel(order.createdAt)}-нд захиалсан`]));
}

const hrefTo = (page: string) => ([first, ...also]: readonly string[]): string => `${page}/${first}${also.length > 0 ? `?also=${also.join(",")}` : ""}`;
/** Сагсны төлбөрийн хуудас: хэд хэдэн захиалга нэг дор. */
export const payHref = hrefTo("/success");
/** Ирсэн барааны карго, хураамж: «Миний захиалга» хэсэгт. */
export const collectPayHref = hrefTo("/t/pay");
