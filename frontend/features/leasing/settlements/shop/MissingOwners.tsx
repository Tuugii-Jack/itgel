import { useState } from "react";
import { Button, Confirm, ErrorNote, Field, LinkButton, Select } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { customerNameLabel, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { SettlementOperator } from "../types";

type Missing = Awaited<ReturnType<typeof adminApi.missingSettlementOwners>>;

/** Хариуцагчгүй тул тооцоо нь үүсээгүй лизинг: хариуцагчийг нь энд ил тод сонгож нэг удаа үүсгэнэ. */
export function MissingOwners({ missing, operators, onOpen, onAssigned }: { missing: Missing; operators: SettlementOperator[]; onOpen: (orderId: string) => void; onAssigned: () => Promise<unknown> }) {
  const toast = useToast();
  const active = operators.filter((operator) => operator.isActive !== false);
  const [picked, setPicked] = useState<ReadonlySet<string>>(() => new Set(missing.orders.filter((order) => order.recordedMissing).map((order) => order.id)));
  const [owner, setOwner] = useState(active[0]?.id ?? "");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const only = missing.orders.length === 1 ? missing.orders[0]! : null;
  const chosen = missing.orders.filter((order) => picked.has(order.id));
  const toggle = (id: string) => { setAsking(false); setPicked((current) => { const next = new Set(current); if (!next.delete(id)) next.add(id); return next; }); };
  const assign = async () => {
    setError(null);
    try {
      const result = await adminApi.assignMissingSettlementOwners({ ownerAdminId: owner, orderIds: [...picked] });
      toast.success(`Тооцоо үүслээ: ${result.orders} захиалга, ${result.created} мөр.`);
      await onAssigned();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Тооцоо үүсгэж чадсангүй.");
    }
  };
  return (
    <section aria-label="Хариуцагчгүй захиалга" className="rounded-[14px] border border-warn-bd bg-warn-bg p-4 lg:px-6 lg:py-5">
      <h2 className="m-0 text-[19px] leading-tight font-bold text-secondary lg:text-[20px]">Хариуцагчгүй {missing.orderCount} захиалга</h2>
      <p className="mt-1 mb-3.5 text-[15px] leading-[1.45] text-ink-2">Тооцоо үүсээгүй тул дээрх дүнд ороогүй.{!only && ` Нийт ${money(missing.amount)}.`}</p>
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-end lg:gap-6">
        <ul className="tnum m-0 flex max-h-[300px] min-w-0 flex-1 list-none flex-col gap-1 overflow-y-auto p-0">{missing.orders.map((order) => (
          <li key={order.id} className="flex items-start gap-3 py-1">
            <input type="checkbox" aria-label={`${customerNameLabel(order.customerName)}, ${order.title} сонгох`} checked={picked.has(order.id)} onChange={() => toggle(order.id)} className="mt-1 size-5 shrink-0 cursor-pointer accent-secondary" />
            <span className="min-w-0"><LinkButton className="text-left wrap-anywhere max-sm:-my-2.5 text-[17px]! font-bold! text-ink! no-underline! hover:underline!" onClick={() => onOpen(order.id)}>{customerNameLabel(order.customerName)}</LinkButton><span className="block text-[15px] wrap-anywhere text-ink-2">{order.title}</span><span className="block text-[16px] text-ink-2">Итгэлд авах {money(order.amount)}</span></span>
          </li>
        ))}</ul>
        {!asking && (
          <div className="flex flex-wrap items-end gap-3 lg:w-[576px]">
            <div className="min-w-0 flex-1 basis-56"><Field label="Хариуцагч"><Select value={owner} onChange={setOwner}><option value="">Сонгоно уу</option>{active.map((operator) => <option key={operator.id} value={operator.id}>{operator.name}</option>)}</Select></Field></div>
            <Button variant="outline" className="min-h-[52px]!" disabled={!owner || picked.size === 0} onClick={() => { setError(null); setAsking(true); }}>Тооцоо үүсгэх</Button>
          </div>
        )}
      </div>
      {asking && (
        <div className="mt-3.5"><Confirm question={`${chosen.length} захиалгын тооцоог ${active.find((operator) => operator.id === owner)?.name ?? ""} дээр үүсгэх үү?`} yes="Тийм, үүсгэх" busyText="Үүсгэж байна…" onNo={() => setAsking(false)} onYes={assign}>
          <span className="tnum">{chosen.slice(0, 5).map((order) => customerNameLabel(order.customerName)).join(", ")}{chosen.length > 5 && ` болон ${chosen.length - 5} захиалга`}. Итгэлд авах {money(chosen.reduce((sum, order) => sum + order.amount, 0))} өр энэ хүн дээр бүртгэгдэнэ.</span>
        </Confirm></div>
      )}
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </section>
  );
}
