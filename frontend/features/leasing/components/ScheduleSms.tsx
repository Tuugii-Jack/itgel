"use client";

import { WorkspaceDialog } from "@/components/admin/WorkspaceDialog";
import { Button, ErrorNote, LinkButton, Skeleton, Textarea } from "@/components/ui";
import { MessageIcon } from "@/components/ui/icons";
import { customerNameLabel, phoneLabel } from "@/lib/format";
import { defaultLeasingSmsTemplate, SMS_TEMPLATE_MAX, type LeasingSmsKind } from "@/lib/leasing";
import { countSms, type SmsCount } from "@/lib/smsCount";
import type { AdminOrderRow } from "@/types";
import type { useScheduleSms } from "../hooks/useScheduleSms";
import { smsSize } from "../sms/compose";

type Sms = ReturnType<typeof useScheduleSms>;

/** Нэг хүн хоёр захиалгатай бол хоёр мессеж очно: хүний тоо, мессежийн тоог ялгаж хэлнэ. */
export const peopleOf = (orders: readonly AdminOrderRow[]): number => new Set(orders.map((order) => order.customer.id)).size;
const sendLabel = (orders: readonly AdminOrderRow[]): string => {
  const people = peopleOf(orders);
  return orders.length === 0 ? "Хүн сонгоно уу" : people === orders.length ? `${people} хүнд илгээх` : `${people} хүнд ${orders.length} мессеж илгээх`;
};

function SendButton({ sms, className = "" }: { sms: Sms; className?: string }) {
  return <Button size="bar" full className={className} disabled={!sms.ready || sms.overLimit || sms.selected.length === 0} busyText="Бэлдэж байна…" onClick={sms.review}><MessageIcon />{sendLabel(sms.selected)}</Button>;
}

/** Мессеж бүр мөнгөтэй: илгээхээс өмнө хэдэн хүнд, хэдэн SMS явахыг хэлнэ. */
const totals = ({ people, phones, sms }: SmsCount): string => `${people} хүн, ${phones} дугаар, ${sms} SMS`;
const NO_PRICE = "Үнэ нь манай системд бүртгэлгүй тул дүнг бодоогүй.";

/** Алдаа нь дарсан товчныхоо дэргэд. Цонх нээлттэй бол цонхон дотроо гарна. */
function Problem({ sms }: { sms: Sms }) {
  if (sms.settingsError) return <ErrorNote onRetry={sms.retrySettings}>{sms.settingsError}</ErrorNote>;
  return sms.error && !sms.draft ? <ErrorNote>{sms.error}</ErrorNote> : null;
}

/** Компьютерын хажуугийн карт: сонгосон эхний хүнд очих мессежийг харуулна. */
export function SmsCard({ sms, onEdit }: { sms: Sms; onEdit: () => void }) {
  const first = sms.selected[0];
  const count = countSms(sms.ready ? sms.selected.map((order) => ({ customerId: order.customer.id, name: order.customer.name, phone: order.customer.phone ?? "", segments: smsSize(sms.textFor(order)).segments })) : []);
  return (
    <section aria-label="SMS сануулах" className="rounded-[14px] border border-line bg-bg px-[22px] pt-5 pb-[22px]">
      <h2 className="m-0 text-[20px] leading-tight font-bold text-secondary">SMS сануулах</h2>
      <p className="tnum mt-1.5 mb-3.5 text-[16px] text-ink-2">{peopleOf(sms.selected)} хүн сонгосон</p>
      {!sms.ready ? !sms.settingsError && <Skeleton className="h-[100px]" /> : first && (
        <p className="m-0 rounded-[16px] rounded-tl-[4px] bg-primary-soft px-4 py-3.5 text-[16px] leading-[1.5] wrap-anywhere whitespace-pre-wrap">{sms.textFor(first)}</p>
      )}
      <div className="mt-2 mb-5 flex justify-between gap-3 px-1 text-[14px] text-ink-2">
        <span className="min-w-0 wrap-anywhere">{first ? `${customerNameLabel(first.customer.name)}-д очих мессеж` : ""}</span>
        <LinkButton disabled={!sms.ready} onClick={onEdit} className="shrink-0 self-start">Загвар засах</LinkButton>
      </div>
      <div className="flex flex-col gap-2.5">
        <Problem sms={sms} />
        {count.sms > 0 && <p className="tnum m-0 text-[16px] leading-[1.45]"><strong>{totals(count)}</strong> <span className="text-ink-2">явна. {NO_PRICE}</span></p>}
        <SendButton sms={sms} />
        <p className="m-0 text-[14px] leading-[1.5] text-ink-2">Товч дарахаас нааш мессеж явахгүй. Илгээхийн өмнө бүх дугаарыг нэг удаа харуулна.</p>
      </div>
    </section>
  );
}

/** Утас, жижиг дэлгэцэд доод талд тогтсон товч. */
export function SmsBar({ sms }: { sms: Sms }) {
  return (
    <div data-bottom-bar className="z-20 flex flex-col gap-2 max-lg:fixed max-lg:inset-x-4 max-lg:bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:max-lg:inset-x-6 lg:sticky lg:bottom-4 lg:mt-4">
      <Problem sms={sms} />
      <SendButton sms={sms} className="disabled:border-line disabled:bg-surface-2 disabled:text-ink-2 disabled:opacity-100" />
    </div>
  );
}

/** Мессежийн загвар. Хадгалахгүйгээр хаавал зөвхөн энэ удаагийн илгээлтэд хэрэглэнэ. */
export function TemplateDialog({ sms, kind, open, onClose }: { sms: Sms; kind: LeasingSmsKind; open: boolean; onClose: () => void }) {
  const dirty = sms.template.trim() !== sms.saved.trim();
  return (
    <WorkspaceDialog open={open} onClose={onClose} title="Мессежийн загвар" className="max-w-[520px]">
      <div className="flex flex-col gap-3 p-4 lg:p-5">
        <p className="m-0 text-[15px] leading-[1.45] text-ink-2">{"{ner}"} нэр, {"{dun}"} дүн, {"{ognoo}"} огноо, {"{honog}"} хоцорсон хоногоор солигдоно.</p>
        <Textarea value={sms.template} onChange={sms.edit} rows={5} resize="y" />
        <div className="flex items-center justify-between gap-3 text-[14px]">
          <span className={`tnum ${sms.overLimit ? "font-semibold text-danger" : "text-ink-2"}`}>{sms.template.length} / {SMS_TEMPLATE_MAX} тэмдэгт</span>
          <LinkButton onClick={() => sms.edit(defaultLeasingSmsTemplate(kind))}>Анхны бичвэр</LinkButton>
        </div>
        {sms.error && <ErrorNote>{sms.error}</ErrorNote>}
        <Button full disabled={!dirty || sms.overLimit} onClick={sms.saveTemplate}>Загвар хадгалах</Button>
        <Button full variant="outline" disabled={sms.overLimit} onClick={onClose}>{dirty ? "Зөвхөн энэ удаа хэрэглэх" : "Хаах"}</Button>
      </div>
    </WorkspaceDialog>
  );
}

/** Илгээхийн өмнөх асуулт: серверээс ирсэн яг тэр хүмүүс, яг тэр бичвэр. */
export function SendDialog({ sms }: { sms: Sms }) {
  const { draft, progress } = sms;
  const rows = draft?.recipients ?? [];
  const customers = new Map(sms.selected.map((order) => [order.id, order.customer.id]));
  const count = countSms(rows.map((row) => ({ ...row, customerId: customers.get(row.orderId) })));
  const sending = progress !== null;
  return (
    <WorkspaceDialog open={draft !== null} onClose={sms.closeDraft} busy={sending} title="Илгээхээс өмнө шалгах" className="max-w-[560px]">
      <div className="flex flex-col gap-3 p-4 lg:p-5">
        <p className="tnum m-0 text-[16px] leading-[1.45]"><strong className="font-bold">{count.phones} дугаарт SMS илгээх үү?</strong> <span className="text-ink-2">Лизингийн дугаараас{draft?.sender ? ` (${draft.sender})` : ""} явна.</span></p>
        {rows.length > 0 && <p className="tnum m-0 text-[16px] leading-[1.45]"><strong>{totals(count)}</strong>{count.repeated.length > 0 && `, үүнээс ${count.repeated.length} хүнд захиалга бүрд нь тусдаа SMS очно`}. <span className="text-ink-2">{NO_PRICE}</span></p>}
        {rows.length > 0 && (
          <ul className="tnum m-0 max-h-[42dvh] list-none divide-y divide-line overflow-y-auto rounded-[12px] border border-line p-0 text-[15px]">
            {rows.map((row) => <li key={row.orderId} className="px-3.5 py-2.5 wrap-anywhere"><strong className="font-bold">{customerNameLabel(row.name)}, {phoneLabel(row.phone)}</strong><span className="block leading-[1.45] whitespace-pre-wrap">{row.text}</span><span className="block text-[14px] text-ink-2">{row.title}, {row.chars} тэмдэгт, {row.segments} SMS</span></li>)}
          </ul>
        )}
        {draft && draft.skipped.length + draft.failed.length > 0 && (
          <p className="tnum m-0 text-[15px] leading-[1.45] text-warn">Илгээхгүй: {[...draft.skipped.map((row) => `${customerNameLabel(row.name)}, ${row.title} (${row.reason})`), ...draft.failed.map((row) => `${customerNameLabel(row.name)}, ${row.title} (${row.error})`)].join(", ")}</p>
        )}
        {progress && <p role="status" className="tnum m-0 text-[15px] font-semibold">SMS илгээж байна: {progress.completed} / {progress.total}</p>}
        {sms.error && <ErrorNote>{sms.error}</ErrorNote>}
        <div className="flex flex-wrap gap-2 max-sm:flex-col-reverse sm:justify-end">
          <Button variant="outline" disabled={sending} onClick={sms.closeDraft}>Болих</Button>
          <Button disabled={rows.length === 0} busyText="Илгээж байна…" onClick={sms.send}>{`Тийм, ${count.phones} дугаарт илгээх`}</Button>
        </div>
      </div>
    </WorkspaceDialog>
  );
}
