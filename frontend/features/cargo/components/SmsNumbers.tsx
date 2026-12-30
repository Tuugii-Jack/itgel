import { money } from "@/lib/format";
import { smsCost, type SmsOutcome } from "@/lib/smsCount";

function Numbers({ label, items }: { label: string; items: { name: string; value: string; tone?: string }[] }) {
  return (
    <dl aria-label={label} className="tnum m-0 grid grid-cols-2 gap-x-4 gap-y-3 sm:flex sm:flex-wrap sm:gap-x-8">
      {items.map((item) => (
        <div key={item.name} className="min-w-0">
          <dt className="text-[14px] text-ink-2">{item.name}</dt>
          <dd className={`m-0 text-[20px] leading-tight font-bold ${item.tone ?? "text-ink"}`}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Илгээж дууссаны дараа. Хариу нь ирээгүйг «яваагүй» гэж хэлэхгүй. */
export function SmsResult({ outcome, priceEach }: { outcome: SmsOutcome; priceEach: number | null | undefined }) {
  const { sent, failed, unknown, left, spent } = outcome, maybe = smsCost(unknown, priceEach);
  return (
    <section role="status" aria-label="SMS-ийн үр дүн" className="rounded-[14px] border border-line bg-surface p-4">
      <h3 className="m-0 mb-3 text-[17px] font-bold">Илгээлтийн дүн</h3>
      <Numbers label="Үр дүн" items={[
        { name: "Явсан", value: String(sent), tone: sent > 0 ? "text-ok" : undefined }, { name: "Яваагүй", value: String(failed + left), tone: failed + left > 0 ? "text-danger" : undefined },
        { name: "Тодорхойгүй", value: String(unknown), tone: unknown > 0 ? "text-warn" : undefined }, ...(spent !== null ? [{ name: "Зарцуулсан", value: money(spent) }] : []),
      ]} />
      {unknown > 0 && <p className="tnum mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">Тодорхойгүй {unknown} SMS-ийн хариу ирээгүй: явсан байж болно{maybe !== null && `, тэгвэл ${money(maybe)} хүртэл нэмж хасагдана. Дахин илгээхэд аль хэдийн явсан нь давхар очихгүй`}.</p>}
      {spent === null && sent > 0 && <p className="mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">Үнэ нь мэдэгдэхгүй тул зарцуулсан дүнг бичээгүй.</p>}
    </section>
  );
}
