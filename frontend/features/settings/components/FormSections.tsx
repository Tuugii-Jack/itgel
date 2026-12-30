"use client";

import type { ReactNode } from "react";
import { Section } from "@/components/admin/Section";
import { Button, Field, Input, LinkButton, Notice, Select, Textarea, Toggle } from "@/components/ui";
import { bankSelectOptions } from "@/lib/banks";
import { AIMAGS, UB_DISTRICTS } from "@/lib/locations";
import type { SettingsEdits, SettingsForm } from "../form";

export type Operator = { id: string; name: string; email: string; isActive: boolean };
type Props = { form: SettingsForm; patch: (edits: SettingsEdits) => void };

const Pair = ({ children }: { children: ReactNode }) => <div className="grid gap-[18px] md:grid-cols-2">{children}</div>;
/** Агуулгаараа өндөр нь тохирно. Мөр шилжүүлсэн хаяг, заавар хэвээр хадгалагдана. */
const FIT = "[field-sizing:content] min-h-[52px]";

export function StoreSection({ form, patch }: Props) {
  return (
    <Section title="Дэлгүүрийн мэдээлэл" hint="Дэлгүүрийн хуудас бүрийн доор харагдана.">
      <div className="flex flex-col gap-[18px]">
        <Pair>
          <Field label="Нэр"><Input value={form.storeName} onChange={(storeName) => patch({ storeName })} /></Field>
          <Field label="Утас"><Input value={form.phone} onChange={(phone) => patch({ phone })} inputMode="tel" /></Field>
        </Pair>
        <Field label="Хаяг"><Textarea rows={2} className={FIT} value={form.address} onChange={(address) => patch({ address })} /></Field>
        <Pair>
          <Field label="Ажлын цаг"><Input value={form.workHours} onChange={(workHours) => patch({ workHours })} /></Field>
          <Field label="Facebook"><Input value={form.facebookUrl} onChange={(facebookUrl) => patch({ facebookUrl })} autoCapitalize="none" spellCheck={false} /></Field>
        </Pair>
      </div>
    </Section>
  );
}

export function PaymentSection({ form, patch, operators }: Props & { operators: Operator[] }) {
  const owner = form.leasingSettlementAdminId;
  const people = operators.filter((person) => person.isActive || person.id === owner);
  return (
    <Section title="Төлбөр, агуулах">
      <div className="flex flex-col gap-[18px]">
        <Pair>
          <Field label="Төлөөгүй захиалгыг цуцлах хугацаа, цаг" hint="Мөнгө огт ороогүй шинэ захиалга л цуцлагдана. 0 гэвэл цуцлахгүй."><Input inputMode="numeric" value={form.unpaidCancelHours} onChange={(unpaidCancelHours) => patch({ unpaidCancelHours })} /></Field>
          <Field label="Үнэгүй хадгалах хоног" hint="Захиалсан бараа бүтэн ирсэн өдрөөс тоолно."><Input inputMode="numeric" value={form.storageFreeDays} onChange={(storageFreeDays) => patch({ storageFreeDays })} /></Field>
          <Field label="Хадгалалтын хураамж, өдөрт ₮" hint="Үнэгүй хоног дууссаны дараа ширхэг бүрд. 0 гэвэл авахгүй. Өмнө нэмэгдсэн хураамж буурахгүй."><Input inputMode="numeric" value={form.storageFeePerDay} onChange={(storageFeePerDay) => patch({ storageFeePerDay })} /></Field>
          <Field label="Лизингийн тооцоо хариуцагч" hint="Лизингийн захиалга баталгаажихад энэ хүн дээр тооцоо үүснэ. Хариуцагчгүй бол үүсэхгүй. Хуучин тооцоо шилжихгүй.">
            <Select value={owner} onChange={(leasingSettlementAdminId) => patch({ leasingSettlementAdminId })}>
              <option value="">Хариуцагчгүй</option>
              {owner && !people.some((person) => person.id === owner) && <option value={owner}>Одоогийн хариуцагч (нэр нь уншигдсангүй)</option>}
              {people.map((person) => <option key={person.id} value={person.id}>{person.name}, {person.isActive ? person.email : "зогсоосон"}</option>)}
            </Select>
          </Field>
        </Pair>
        <div className="flex flex-col gap-[18px] border-t border-line pt-[18px]">
          <div className="grid gap-[18px] md:grid-cols-3">
            <Field label="Банк">
              <Select value={form.bankName} onChange={(bankName) => patch({ bankName })}>
                <option value="">Сонгоогүй</option>
                {bankSelectOptions(form.bankName).map(({ value }) => <option key={value} value={value}>{value}</option>)}
              </Select>
            </Field>
            <Field label="Дансны дугаар"><Input value={form.bankAccountNumber} onChange={(bankAccountNumber) => patch({ bankAccountNumber })} autoComplete="off" placeholder="Дансны дугаар" /></Field>
            <Field label="Хүлээн авагч"><Input value={form.bankAccountName} onChange={(bankAccountName) => patch({ bankAccountName })} autoComplete="off" placeholder="Нэр" /></Field>
          </div>
          <Field label="Нэмэлт заавар"><Textarea rows={2} className={FIT} value={form.paymentNote} onChange={(paymentNote) => patch({ paymentNote })} /></Field>
          <p className="m-0 text-[14px] text-ink-2">Зөвхөн дотоод бүртгэл. Хэрэглэгч QPay-ээр төлнө.</p>
        </div>
      </div>
    </Section>
  );
}

export function DeliverySection({ form, patch }: Props) {
  const names = [...new Set([...UB_DISTRICTS, ...form.districts])];
  const { moreDistricts } = form;
  const pick = (name: string, on: boolean) => patch({ districts: on ? [...form.districts, name] : form.districts.filter((other) => other !== name) });
  return (
    <Section title="Хүргэлт">
      <div className="flex flex-col gap-[18px]">
        <div>
          <div className="mb-2 text-[16px] font-semibold">Хүргэх дүүрэг</div>
          <div className="flex flex-wrap gap-2">
            {names.map((name) => (
              <label key={name} className="flex min-h-12 max-w-full cursor-pointer items-center gap-2.5 rounded-[10px] border border-[#d6d3d1] px-3.5 py-1.5 text-[16px]">
                <input type="checkbox" checked={form.districts.includes(name)} onChange={(event) => pick(name, event.target.checked)} className="size-[22px] shrink-0 accent-secondary" />
                <span className="min-w-0 wrap-anywhere">{name}</span>
              </label>
            ))}
          </div>
          {moreDistricts.map((name, i) => (
            <div key={i} className="mt-2.5 flex items-center gap-2">
              <div className="min-w-0 flex-1 md:max-w-[340px]"><Input aria-label="Нэмэх дүүрэг" value={name} onChange={(text) => patch({ moreDistricts: moreDistricts.map((other, at) => (at === i ? text : other)) })} placeholder="Жишээ: Баянзүрх" autoFocus maxLength={60} /></div>
              <Button size="sm" variant="ghost" onClick={() => patch({ moreDistricts: moreDistricts.filter((_, at) => at !== i) })}>Хасах</Button>
            </div>
          ))}
          <Button size="sm" variant="outline" className="mt-2.5" onClick={() => patch({ moreDistricts: [...moreDistricts, ""] })}>Дүүрэг нэмэх</Button>
        </div>
        {form.districts.length === 0 && !moreDistricts.some((name) => name.trim()) && <Notice tone="warn">Нэг ч дүүрэг сонгоогүй бол хэрэглэгчид {UB_DISTRICTS.length} дүүрэг бүгд харагдана.</Notice>}
        <Notice tone="brand">
          Орон нутгийн 21 аймаг бүгд сонгогдоно. Үүнийг өөрчлөхгүй.
          <details><summary className="flex min-h-11 cursor-pointer items-center font-semibold underline underline-offset-3">Аймгуудыг харах</summary>{AIMAGS.join(", ")}</details>
        </Notice>
      </div>
    </Section>
  );
}

export function AutomationSection({ form, patch, onEditHours }: Props & { onEditHours: () => void }) {
  const hours = form.unpaidCancelHours.trim();
  const off = /^0+$/.test(hours);
  return (
    <Section title="Автомат үйлдэл">
      <div className="border-t border-line py-3">
        <Toggle label="Хугацаа дуусахад захиалгыг хаах" hint="Гаргахдаа тавьсан өдөр, цагт бараа өөрөө хаагдана." checked={form.autoCloseOnDeadline} onChange={(autoCloseOnDeadline) => patch({ autoCloseOnDeadline })} />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-line py-3">
        <div className="min-w-0 flex-1 basis-[220px]">
          <div className="text-[16px]">Төлөөгүй захиалгыг цуцлах</div>
          <div className="text-[14px] text-ink-2">{off ? "Унтраалттай. " : `${hours || "—"} цагийн дараа. `}Мөнгө орсон захиалгыг хэзээ ч цуцлахгүй.</div>
        </div>
        <LinkButton className="min-h-11 text-[15px]" onClick={onEditHours}>Хугацааг өөрчлөх</LinkButton>
      </div>
      <div className="border-t border-line pt-3.5"><Notice tone="brand">Бараа ирсэн SMS өөрөө явахгүй. Ачааг хүлээн авсны дараа та товчоор илгээнэ.</Notice></div>
    </Section>
  );
}
