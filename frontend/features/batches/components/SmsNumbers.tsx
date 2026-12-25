import { LowBalance } from "@/components/admin/LowBalance";
import { Notice } from "@/components/ui";
import { customerNameLabel, money, phoneLabel } from "@/lib/format";
import { countSkipped, countSms, smsCost, type SmsOutcome } from "@/lib/smsCount";
import type { ArrivalSmsPreview } from "@/types";

const NAMES = 6;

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

/** Илгээх товч дарахаас өмнө: хэдэн хүнд, хэдэн SMS, хэдэн төгрөг, хэнийг яагаад алгасах. */
export function SmsPlan({ preview }: { preview: ArrivalSmsPreview }) {
  const { people, phones, sms, repeated } = countSms(preview.recipients, preview.template), skipped = countSkipped(preview.skipped);
  const cost = smsCost(sms, preview.priceEach);
  return (
    <div className="flex flex-col gap-3 p-4 lg:px-6">
      {preview.lowBalance && <LowBalance />}
      {preview.recipients.length > 0 && (
        <>
          <Numbers label="Илгээх SMS" items={[
            { name: "Хүн", value: String(people) }, { name: "Дугаар", value: String(phones) }, { name: "SMS", value: String(sms) },
            { name: "Нэг SMS", value: preview.priceEach ? money(preview.priceEach) : "Үнэ мэдэгдэхгүй" }, ...(cost !== null ? [{ name: "Нийт дүн", value: money(cost), tone: "text-secondary" }] : []),
          ]} />
          {cost !== null ? <p className="m-0 text-[14px] leading-[1.45] text-ink-2">Ойролцоо дүн, НӨАТ ороогүй.</p> : <p className="m-0 text-[14px] leading-[1.45] text-ink-2">SMS үйлчилгээний үнэ манай системд бүртгэлгүй тул дүнг бодоогүй.</p>}
          {repeated.length > 0 && (
            <Notice tone="warn" title={`${repeated.length} хүнд нэгээс олон SMS очно`}>
              <span className="tnum block">Захиалга бүрд нэг SMS явна.</span>
              <ul className="tnum mt-1.5 mb-0 list-none p-0">{repeated.slice(0, NAMES).map((row) => <li key={row.phone} className="wrap-anywhere"><strong>{customerNameLabel(row.name)}</strong> {phoneLabel(row.phone)}: {row.orders} захиалга, {row.sms} SMS</li>)}</ul>
              {repeated.length > NAMES && <span className="tnum block">Бас {repeated.length - NAMES} хүн.</span>}
            </Notice>
          )}
        </>
      )}
      {skipped.people > 0 && <p className="tnum m-0 text-[15px] leading-[1.5]"><strong>Алгасах {skipped.people} хүн:</strong> {skipped.reasons.map((row) => `${row.label} ${row.people}`).join(", ")}.</p>}
    </div>
  );
}

/** Илгээж дууссаны дараа. Хариу нь ирээгүйг «яваагүй» гэж хэлэхгүй. */
export function SmsResult({ outcome, priceEach }: { outcome: SmsOutcome; priceEach: number | null | undefined }) {
  const { sent, failed, unknown, left, spent } = outcome, maybe = smsCost(unknown, priceEach);
  return (
    <section role="status" aria-label="SMS-ийн үр дүн" className="rounded-[14px] border border-line bg-surface p-4">
      <h3 className="m-0 mb-3 text-[17px] font-bold">Илгээж дууслаа</h3>
      <Numbers label="Үр дүн" items={[
        { name: "Явсан", value: String(sent), tone: sent > 0 ? "text-ok" : undefined }, { name: "Яваагүй", value: String(failed + left), tone: failed + left > 0 ? "text-danger" : undefined },
        { name: "Тодорхойгүй", value: String(unknown), tone: unknown > 0 ? "text-warn" : undefined }, ...(spent !== null ? [{ name: "Зарцуулсан", value: money(spent) }] : []),
      ]} />
      {unknown > 0 && <p className="tnum mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">Тодорхойгүй {unknown} SMS-ийн хариу ирээгүй: явсан байж болно{maybe !== null && `, тэгвэл ${money(maybe)} хүртэл нэмж хасагдана`}. Дахин илгээхэд аль хэдийн явсан нь давхар очихгүй.</p>}
      {spent === null && sent > 0 && <p className="mt-3 mb-0 text-[15px] leading-[1.45] text-ink-2">Үнэ нь мэдэгдэхгүй тул зарцуулсан дүнг бичээгүй.</p>}
    </section>
  );
}
