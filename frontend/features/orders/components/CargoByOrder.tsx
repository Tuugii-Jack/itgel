import Link from "next/link";
import { Button, buttonClass, LinkPending, Notice } from "@/components/ui";
import { money } from "@/lib/format";
import type { ChosenOrder } from "../shop-api";

/** Хэд хэдэн захиалгын барааг хамт сонгоход аль нь аль захиалгынх болохыг ялгана. */
export const OrderHeading = ({ name }: { name?: string }) => (
  <h3 className="tnum m-0 border-t border-line pt-3.5 pb-1 text-[15px] font-semibold wrap-anywhere text-ink-2">{name}-нд захиалсан</h3>
);

/** Нэхэмжлэл захиалга бүрд тусдаа: аль захиалгад хэдийг төлөхийг харуулна. */
export function CargoByOrder({ orders, names, onDone }: { orders: ChosenOrder[]; /** Захиалгын нэр, кодоор. */ names: ReadonlyMap<string, string>; onDone: () => unknown }) {
  return (
    <section className="mx-auto flex max-w-[620px] flex-col gap-5">
      <div>
        <h1 className="m-0 text-[28px] leading-[1.15] font-extrabold tracking-[-0.03em] text-secondary lg:text-[36px]">Хүргэлт сонгогдлоо</h1>
        <p className="mt-2 mb-0 text-[17px] leading-[1.5] text-ink-2">Каргогоо захиалга бүрээр QPay-ээр төлнө. Төлсний дараа хүргэгдэнэ.</p>
      </div>
      <ul className="m-0 list-none border-b border-line p-0">
        {orders.map((order) => (
          <li key={order.code} className="flex items-center justify-between gap-3 border-t border-line py-3.5">
            <span className="tnum min-w-0"><span className="block text-[15px] wrap-anywhere text-ink-2">{names.get(order.code)}, карго</span><strong className="text-[20px]">{money(order.dueAmount)}</strong></span>
            <Link href={`/t/${order.code}`} aria-label={`${names.get(order.code)}, карго: төлөх`} className={buttonClass({ size: "bar" })}>Төлөх<LinkPending /></Link>
          </li>
        ))}
      </ul>
      <Button full size="bar" variant="outline" onClick={onDone}>Дараа төлөх</Button>
    </section>
  );
}

/** Шинэ хаяг бичвэл хамт очих, бэлдэж байгаа бараа. */
export const MovedNotice = ({ goods }: { goods: string[] }) => (goods.length > 0 ? <Notice tone="warn" title="Бэлдэж байгаа бараа ч энэ хаягаар очно">{goods.join(", ")}</Notice> : null);
