import { Input, Tabs } from "@/components/ui";
import { WAY_LABEL, type PayWay } from "../counter";

/** Хэрэглэгч яаж төлөх вэ. Дансаар бол банкны хуулга дээрх гүйлгээний дугаар заавал. */
export function CounterWay({ ways, way, onWay, reference, onReference, locked }: { ways: PayWay[]; way: PayWay; onWay: (way: PayWay) => void; reference: string; onReference: (value: string) => void; locked: boolean }) {
  return (
    <fieldset disabled={locked} className="m-0 mt-3.5 min-w-0 border-0 p-0 text-ink">
      <legend className="mb-2 p-0 text-[16px] font-semibold">Яаж төлөх вэ</legend>
      <Tabs label="Төлбөрийн арга" chips className="flex-wrap" value={way} onChange={onWay} items={ways.map((id) => ({ id, label: WAY_LABEL[id] }))} />
      {way === "BANK_TRANSFER" && (
        <label className="mt-3 flex flex-col gap-1.5">
          <span className="text-[16px] font-semibold">Гүйлгээний дугаар</span>
          <Input value={reference} onChange={onReference} maxLength={120} placeholder="Банкны хуулгаас" autoComplete="off" />
        </label>
      )}
    </fieldset>
  );
}
