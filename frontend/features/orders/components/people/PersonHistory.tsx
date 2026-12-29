import { Panel } from "@/components/admin/shared";
import { recentLabel } from "@/lib/format";
import type { PersonEvent } from "@/types";
import { OrderLink } from "./OrderLink";

/** Бүх захиалгынх нь түүх нэг дор: хэн, хэзээ, юу хийсэн. Сервер зөвхөн ADMIN, OWNER-т өгнө. */
export function PersonHistory({ events, onOpenOrder, className }: { events: PersonEvent[]; onOpenOrder: (id: string) => void; className?: string }) {
  return (
    <Panel title="Түүх" className={`overflow-clip ${className ?? ""}`}>
      {events.length === 0 ? <p className="m-0 px-4 py-4 text-[15px] text-ink-2 lg:px-6">Түүх алга.</p> : (
        <ol className="m-0 max-h-[640px] list-none divide-y divide-line overflow-y-auto p-0">{events.map((event) => (
          <li key={event.id} className="tnum px-4 py-3 text-[15px] leading-[1.45] lg:px-6">
            <div className="font-semibold wrap-anywhere">{event.title}</div>
            {event.detail && <div className="wrap-anywhere text-ink-2">{event.detail}</div>}
            <OrderLink id={event.orderId} onOpen={onOpenOrder} className="relative inline-block wrap-anywhere text-secondary underline underline-offset-3 before:absolute before:-inset-y-2.5 before:inset-x-0">{event.order}</OrderLink>
            <div className="text-ink-2">{event.by}, <time dateTime={event.at}>{recentLabel(event.at)}</time></div>
          </li>
        ))}</ol>
      )}
    </Panel>
  );
}
