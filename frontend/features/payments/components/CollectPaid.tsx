import Link from "next/link";
import type { ReactNode } from "react";
import { OrderThumb } from "@/components/shop/OrderThumb";
import { buttonClass, LinkPending, Slant } from "@/components/ui";
import { CheckIcon, StoreIcon, TruckIcon } from "@/components/ui/icons";
import { DELIVERY_TERMS } from "@/lib/delivery";
import { money } from "@/lib/format";
import { ITEM_FULFILMENT_LABEL } from "@/lib/fulfilment";
import type { PublicOrder, Store } from "@/types";

/** Ирсэн барааныхаа карго, хураамжийг төлсөн: одоо юу болох нь сонгосон аргаар. */
export function CollectPaid({ orders, store }: { orders: PublicOrder[]; store: Store | null }) {
  const items = orders.flatMap((order) => order.items.filter((item) => !item.cancelled && item.fulfilment && (item.pickableQty ?? 0) > 0));
  const fees = orders.reduce((sum, order) => sum + (order.cargoFee ?? 0) + (order.storageFee ?? 0), 0), has = (method: string) => items.some((item) => item.fulfilment === method);
  return (
    <div className="mx-auto w-full max-w-[720px] px-4 pt-11 pb-12 lg:px-6 lg:pt-14 lg:pb-20">
      <Slant className="h-[76px] w-[92px] bg-primary text-secondary lg:h-[96px] lg:w-[116px] [&>svg]:size-10"><CheckIcon /></Slant>
      <h1 className="m-0 mt-[22px] text-[36px] leading-[1.08] font-extrabold tracking-[-0.04em] text-secondary lg:text-[52px]">Төлбөр орлоо, баярлалаа</h1>
      {fees > 0 && <p className="tnum mt-3 mb-0 text-[18px] leading-[1.5] text-ink-2">Карго, хураамж {money(fees)} төлсөн.</p>}
      <div className="mt-6 flex flex-col gap-3">
        {has("DELIVERY") && <Next icon={<TruckIcon />} title="Хүргүүлнэ">{DELIVERY_TERMS}</Next>}
        {has("PICKUP") && <Next icon={<StoreIcon />} title="Очиж авна">Утасны дугаар, нэрээ хэлнэ.{store && <span className="block">{store.address}, {store.workHours}</span>}</Next>}
      </div>
      <ul className="m-0 mt-7 list-none border-b border-line p-0">
        {items.map((item) => (
          <li key={item.id} className="grid min-h-16 grid-cols-[auto_minmax(0,1fr)] items-center gap-3.5 border-t border-line py-3.5">
            <OrderThumb src={item.image} />
            <span className="min-w-0"><span className="block text-[17px] leading-[1.3] font-semibold wrap-break-word">{item.name}</span><span className="tnum text-[15px] text-ink-2">{item.pickableQty} ширхэг, {ITEM_FULFILMENT_LABEL[item.fulfilment!].toLowerCase()}</span></span>
          </li>
        ))}
      </ul>
      <Link href="/t" className={`${buttonClass({ size: "lg" })} mt-7 w-full sm:w-auto sm:px-9`}>Миний захиалга<LinkPending /></Link>
    </div>
  );
}

const Next = ({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) => (
  <section className="flex gap-3.5 rounded-[18px] bg-primary-soft p-5 text-[16px] leading-[1.5]">
    <span className="text-secondary [&>svg]:size-7">{icon}</span>
    <div className="tnum"><h2 className="m-0 text-[18px] leading-tight font-bold text-secondary">{title}</h2><div className="mt-1">{children}</div></div>
  </section>
);
