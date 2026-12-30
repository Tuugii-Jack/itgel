import Link from "next/link";
import { Panel } from "@/components/admin/shared";
import { LinkPending } from "@/components/ui";
import { PhoneIcon } from "@/components/ui/icons";
import { customerNameLabel, phoneLabel } from "@/lib/format";
import type { AdminOrderDetail } from "@/types";

/** Хэний захиалга вэ: нэр нь хэрэглэгчийн хуудас руу, хажууд нь залгах товч. */
export function OrderCustomer({ customer, portal }: { customer: AdminOrderDetail["customer"]; portal: "shop" | "leasing" }) {
  return (
    <Panel className="flex items-center justify-between gap-3 px-4 py-4 lg:px-6">
      <div className="min-w-0">
        <Link href={`/workspace/${portal}/customers?id=${encodeURIComponent(customer.id)}`} prefetch={false} className="relative -my-2 inline-flex min-h-11 max-w-full items-center text-[20px] wrap-anywhere font-bold text-secondary no-underline hover:underline">{customerNameLabel(customer.name)}<LinkPending /></Link>
        <div className="tnum text-[17px] tracking-[0.02em]">{phoneLabel(customer.phone)}</div>
        {customer.email && <div className="text-[15px] wrap-anywhere text-ink-2">{customer.email}</div>}
      </div>
      {customer.phone && <a href={`tel:${customer.phone}`} className="press flex min-h-12 shrink-0 items-center gap-2 rounded-[12px] border border-primary-muted bg-primary-soft px-4 text-[15px] font-semibold text-secondary no-underline active:bg-primary-muted"><PhoneIcon />Залгах</a>}
    </Panel>
  );
}
