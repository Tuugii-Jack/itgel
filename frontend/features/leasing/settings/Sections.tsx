import { useState, type ReactNode } from "react";
import { Plus, X } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { LeasingPaySchedule } from "@/components/LeasingPaySchedule";
import { Button, Field, IconButton, Input, LinkButton, Notice, Select, Textarea } from "@/components/ui";
import { bankSelectOptions } from "@/lib/banks";
import { money } from "@/lib/format";
import { buildLeasingPayPlan, DEFAULT_LEASING_PAY_GAPS, DEFAULT_LEASING_SMS_TEMPLATES, fillLeasingCopy, formatLeasingPercent, leasingFeeOf, leasingRatePercent } from "@/lib/leasing";
import { parseMoneyInput } from "@/lib/moneyInput";
import type { LeasingSettings } from "@/types";
import { MoneyInput } from "@/features/catalog/components/FormParts";
import { maxOf, nameOf, readGaps, readTiers, tierRows, type LeasingEdits, type LeasingForm, type TextKey } from "./form";

type Props = { form: LeasingForm; patch: (edits: LeasingEdits) => void };
const Pair = ({ children }: { children: ReactNode }) => <div className="grid gap-[18px] md:grid-cols-2">{children}</div>;
const FIT = "[field-sizing:content] min-h-[52px]";

export function TermsSection({ form, patch, suggested }: Props & { suggested: LeasingSettings["suggestedFeeTiers"] }) {
  const { tiers, gaps } = form;
  const setTier = (index: number, next: Partial<LeasingForm["tiers"][number]>) => patch({ tiers: tiers.map((row, i) => (i === index ? { ...row, ...next } : row)) });
  const floors = tiers.filter((row) => /^0+$/.test(row.min.trim())).length;
  const read = readGaps(gaps);
  const split = (parts: number) => gaps.length !== parts && patch({ gaps: parts === 2 ? [gaps[0] || "10", gaps[1] || "11"] : [gaps[0] || "5", gaps[1] || "8", gaps[2] || "8"] });
  return (
    <>
      <Section title="Шимтгэл" aside={<Button size="sm" variant="soft" onClick={() => patch({ tiers: [{ min: "", rate: "" }, ...tiers] })}><Plus className="size-5" aria-hidden />Шатлал нэмэх</Button>}>
        <div className="flex flex-col gap-3.5">{tiers.map((row, index) => {
          const last = /^0+$/.test(row.min.trim()) && floors <= 1;
          return (
            <div key={index} role="group" aria-label={`${index + 1}-р шатлал`} className="grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_44px] items-end gap-2 border-t border-line pt-3.5 md:gap-3">
              <Field label="Үнэ, ₮-өөс дээш"><MoneyInput value={row.min} onChange={(min) => setTier(index, { min })} className="font-medium!" /></Field>
              <Field label="Шимтгэл, %"><Input value={row.rate} onChange={(rate) => setTier(index, { rate })} inputMode="decimal" autoComplete="off" className="tnum font-medium" /></Field>
              {last ? <span /> : <span className="mb-1"><IconButton label={`${index + 1}-р шатлалыг хасах`} onClick={() => patch({ tiers: tiers.filter((_, i) => i !== index) })}><X className="size-5" aria-hidden /></IconButton></span>}
            </div>
          );
        })}</div>
        <p className="mt-3.5 mb-0 text-[15px] leading-[1.45] text-ink-2">Шимтгэлийн шатлал барааны нийт үнээс хамаарна. 0₮-өөс эхэлсэн мөр заавал байна.</p>
        {suggested.length > 0 && <p className="mt-2 mb-0 text-[15px] leading-[1.45] text-ink-2">Жишээ нь {suggested.map((tier) => (tier.minAmount > 0 ? `${money(tier.minAmount)}-өөс дээш ${tier.ratePercent}%` : `бусад нь ${tier.ratePercent}%`)).join(", ")}. <LinkButton className="max-sm:-my-2.5" onClick={() => patch({ tiers: tierRows(suggested) })}>Жишээг авах</LinkButton></p>}
      </Section>
      <Section title="Үндсэн төлбөрийн хуваарь">
        <div className="mb-3.5 flex flex-wrap items-center gap-2">
          {[2, 3].map((parts) => <Button key={parts} size="sm" variant={gaps.length === parts ? "soft" : "outline"} aria-pressed={gaps.length === parts} onClick={() => split(parts)}>{parts} хуваах</Button>)}
          <Button size="sm" variant="ghost" onClick={() => patch({ gaps: DEFAULT_LEASING_PAY_GAPS.map(String) })}>{DEFAULT_LEASING_PAY_GAPS.join(", ")} хоног болгох</Button>
        </div>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(210px,100%),1fr))] gap-[18px]">{gaps.map((value, index) => (
          <Field key={index} label={index === 0 ? "1-р төлөлт хүртэл, хоног" : index === gaps.length - 1 ? "Сүүлийнх хүртэл, хоног" : `${index + 1}-р төлөлт хүртэл, хоног`}><Input value={value} onChange={(text) => patch({ gaps: gaps.map((gap, i) => (i === index ? text : gap)) })} inputMode="numeric" autoComplete="off" className="tnum font-medium" /></Field>
        ))}</div>
        <p className={`tnum mt-3 mb-0 text-[15px] ${"problem" in read ? "text-warn" : "text-ink-2"}`}>{"problem" in read ? read.problem : `Нийт ${read.gaps.reduce((sum, days) => sum + days, 0)} хоног. 7-оос 90 хоног байж болно.`}</p>
        <p className="mt-1 mb-0 text-[15px] leading-[1.45] text-ink-2">Сүүлийн төлөлт бараа ирэх үетэй давхцана.</p>
      </Section>
    </>
  );
}

export function ContactSection({ form, patch }: Props) {
  return (
    <Section title="Холбоо барих" hint="Лизингээр авсан хүний захиалга дээр харагдана. Дэлгүүрийн утас өөрчлөгдөхгүй.">
      <div className="flex flex-col gap-[18px]">
        <Pair>
          <Field label="Харагдах нэр"><Input value={form.publicName} onChange={(publicName) => patch({ publicName })} maxLength={maxOf("publicName")} placeholder="Жишээ: Итгэл лизинг" /></Field>
          <Field label="Утас"><Input value={form.contactPhone} onChange={(contactPhone) => patch({ contactPhone })} inputMode="tel" maxLength={maxOf("contactPhone")} placeholder="8 оронтой" /></Field>
        </Pair>
        <Field label="Чатын холбоос"><Input value={form.chatUrl} onChange={(chatUrl) => patch({ chatUrl })} autoCapitalize="none" spellCheck={false} maxLength={maxOf("chatUrl")} placeholder="https://" /></Field>
      </div>
    </Section>
  );
}

export function PaymentSection({ form, patch, admin }: Props & { admin: LeasingSettings["settlementAdmin"] }) {
  return (
    <>
      <Section title="Данс" hint="Зөвхөн лизингийн данс. Дэлгүүрийнхтэй холилдохгүй.">
        <div className="flex flex-col gap-[18px]">
          <div className="grid gap-[18px] md:grid-cols-3">
            <Field label="Банк">
              <Select value={form.bankName} onChange={(bankName) => patch({ bankName })}>
                <option value="">Сонгоогүй</option>
                {bankSelectOptions(form.bankName).map(({ value }) => <option key={value} value={value}>{value}</option>)}
              </Select>
            </Field>
            <Field label="Дансны дугаар"><Input value={form.bankAccountNumber} onChange={(bankAccountNumber) => patch({ bankAccountNumber })} autoComplete="off" maxLength={maxOf("bankAccountNumber")} placeholder="Дансны дугаар" /></Field>
            <Field label="Хүлээн авагч"><Input value={form.bankAccountName} onChange={(bankAccountName) => patch({ bankAccountName })} autoComplete="off" maxLength={maxOf("bankAccountName")} placeholder="Нэр" /></Field>
          </div>
          <Field label="Нэмэлт заавар"><Textarea rows={2} className={FIT} value={form.paymentNote} onChange={(paymentNote) => patch({ paymentNote })} /></Field>
        </div>
      </Section>
      <Section title="Итгэлд төлөх хариуцагч">
        {admin ? <p className="m-0 text-[16px] leading-[1.45] wrap-anywhere"><strong className="font-semibold">{admin.name}</strong>, {admin.email}{!admin.isActive && <span className="text-warn">, идэвхгүй</span>}</p>
          : <Notice tone="warn">Үндсэн админ хариуцагч тохируулаагүй байна. Шимтгэл төлөгдсөн захиалгад Итгэлд төлөх тооцоо өөрөө үүсэхгүй.</Notice>}
        {admin && <p className="mt-1 mb-0 text-[15px] text-ink-2">Үндсэн админ солино.</p>}
      </Section>
    </>
  );
}

export function CopySection({ form, patch }: Props) {
  return (
    <Section title="Хэрэглэгчид харагдах нөхцөл" hint="{fee} гэвэл шимтгэлийн дүн, {percent} гэвэл хувь нь хүн бүрд орно.">
      <div className="flex flex-col gap-[18px]">
        <Field label="Гарчиг"><Input value={form.termsTitle} onChange={(termsTitle) => patch({ termsTitle })} maxLength={maxOf("termsTitle")} /></Field>
        <Field label="Сагсан дээрх тайлбар"><Textarea rows={2} className={FIT} value={form.choiceHint} onChange={(choiceHint) => patch({ choiceHint })} /></Field>
        <Field label="Дэлгэрэнгүй"><Textarea rows={5} resize="y" className="[field-sizing:content] min-h-[140px]" value={form.termsBody} onChange={(termsBody) => patch({ termsBody })} /></Field>
      </div>
    </Section>
  );
}

const SMS: [TextKey, string][] = [["smsDueToday", DEFAULT_LEASING_SMS_TEMPLATES.dueToday], ["smsOverdue", DEFAULT_LEASING_SMS_TEMPLATES.overdue], ["smsArrivedUnpaid", DEFAULT_LEASING_SMS_TEMPLATES.arrivedUnpaid]];
export function SmsSection({ form, patch }: Props) {
  return (
    <Section title="Сануулах SMS" hint="{ner} нэр, {dun} дүн, {ognoo} огноо, {honog} хоног: оронд нь хүн бүрийнх нь орно. Хоосон бол анхны бичвэр явна.">
      <div className="flex flex-col gap-[18px]">{SMS.map(([key, original]) => {
        const length = form[key].length, over = length > maxOf(key);
        return (
          <div key={key}>
            <Field label={nameOf(key)}><Textarea rows={3} resize="y" className="[field-sizing:content] min-h-[104px]" value={form[key]} onChange={(text) => patch({ [key]: text })} /></Field>
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-4 text-[14px]"><span className={`tnum ${over ? "font-semibold text-danger" : "text-ink-2"}`}>{length} / {maxOf(key)} тэмдэгт</span>{form[key] !== original && <LinkButton className="max-sm:-my-2.5 text-[15px]" aria-label={`${nameOf(key)}: анхны бичвэр`} onClick={() => patch({ [key]: original })}>Анхны бичвэр</LinkButton>}</div>
          </div>
        );
      })}</div>
    </Section>
  );
}

/** Хадгалаагүй өөрчлөлтийг ч тооцно: хадгалахаасаа өмнө үзнэ. */
export function PreviewSection({ form }: { form: LeasingForm }) {
  const [sample, setSample] = useState("350,000");
  const price = parseMoneyInput(sample) ?? 0, tiers = readTiers(form.tiers), gaps = readGaps(form.gaps);
  const problem = "problem" in tiers ? tiers.problem : "problem" in gaps ? gaps.problem : null;
  const rates = "tiers" in tiers ? tiers.tiers : [], days = "gaps" in gaps ? gaps.gaps : [];
  const percent = leasingRatePercent(price, rates), fee = leasingFeeOf(price, rates);
  const plan = price > 0 && !problem ? buildLeasingPayPlan({ isLeasing: true, subtotal: price, leasingFee: fee, paidAmount: 0, refundedAmount: 0, payGaps: days }) : null;
  const copy = (text: string) => fillLeasingCopy(text, { percent, fee, feeText: money(fee) });
  const each = plan?.steps.find((step) => step.kind === "INSTALLMENT")?.amount ?? 0;
  return (
    <Section title="Тооцоо турших">
      <div className="max-w-[320px]"><Field label="Барааны үнэ, ₮"><MoneyInput value={sample} onChange={setSample} className="text-[22px]!" /></Field></div>
      {problem ? <p className="mt-4 mb-0 text-[15px] text-warn">{problem}</p> : plan && (
        <>
          <dl className="tnum mt-4 mb-0 flex flex-col text-[16px]">{[[`Одоо төлөх шимтгэл, ${formatLeasingPercent(percent)}%`, fee], [`${days.length} хуваахад, нэг удаад`, each], ["Нийт төлөх", price + fee]].map(([label, value]) => <div key={label} className="flex justify-between gap-4 border-t border-line py-3"><dt className="text-ink-2">{label}</dt><dd className="m-0 font-bold">{money(Number(value))}</dd></div>)}</dl>
          <div className="mt-1 grid gap-3.5 xl:grid-cols-2">
            <LeasingPaySchedule plan={plan} />
            <div className="rounded-[12px] bg-surface p-3.5 text-[15px] leading-[1.5]">
              <div className="mb-1 font-semibold">Хэрэглэгчид харагдах бичвэр</div>
              <p className="mt-0 mb-3 wrap-anywhere text-ink-2">{copy(form.choiceHint)}</p>
              <div className="mb-1 font-semibold wrap-anywhere">{form.termsTitle || "Лизингийн нөхцөл"}</div>
              <p className="m-0 wrap-anywhere whitespace-pre-line text-ink-2">{copy(form.termsBody)}</p>
            </div>
          </div>
        </>
      )}
    </Section>
  );
}
