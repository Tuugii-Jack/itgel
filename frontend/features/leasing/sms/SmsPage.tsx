"use client";

import { useState } from "react";
import { SearchField } from "@/components/admin/SearchField";
import { Section } from "@/components/admin/Section";
import { PageHead } from "@/components/admin/shared";
import { Button, Confirm, ErrorNote, Field, IconButton, LinkButton, Notice, Skeleton, Stale, Textarea } from "@/components/ui";
import { CloseIcon } from "@/components/ui/icons";
import { leasingApi } from "@/lib/api";
import { customerNameLabel, phoneLabel } from "@/lib/format";
import { smsStatusLabel, smsToastForSend } from "@/lib/smsStatus";
import { useToast } from "@/lib/toast";
import { useKeyed } from "@/lib/useKeyed";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { isMobile, MAX_CHARS, MAX_PHONES, parsePhones, smsSize } from "./compose";
import { useSmsSend } from "./useSmsSend";

const SHOWN = 30;
const fetchCustomers = (key: string) => leasingApi.customers({ q: (JSON.parse(key) as { q?: string }).q, pageSize: SHOWN });

/** Лизингийн чөлөөт SMS. Мессеж бүр мөнгөтэй тул яг хэнд, юу очихыг харуулж нэг асууна. */
export function LeasingSmsPage() {
  const toast = useToast();
  const [q] = useWorkspaceQuery("q", "", true);
  const customers = useKeyed(JSON.stringify({ q: q.trim() || undefined }), fetchCustomers, q.trim() ? 300 : 0);
  /** Утас → нэр. Хайлт солигдсон ч сонгосон хүн хэвээр. */
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [typed, setTyped] = useState("");
  const [text, setText] = useState("");
  const sms = useSmsSend();
  const { draft, unfinished, progress, error } = sms;

  const other = parsePhones(typed);
  const phones = [...new Set([...picked.keys(), ...other.phones])];
  const size = smsSize(text);
  const missing = phones.length === 0 ? "Хүнээ сонгох эсвэл дугаар бичнэ үү." : other.invalid.length > 0 ? "Буруу дугаараа засна уу." : phones.length > MAX_PHONES ? `Нэг удаад ${MAX_PHONES} хүртэл дугаарт илгээнэ.`
    : !text.trim() ? "Мессежээ бичнэ үү." : size.chars > MAX_CHARS ? `Мессеж ${MAX_CHARS} тэмдэгтээс урт байна.` : null;
  /** Юу ч өөрчилсөн өмнөх асуулт хүчингүй: шинээр шалгана. */
  const edit = <T,>(set: (value: T) => void) => (value: T) => { sms.close(); set(value); };
  const pick = (phone: string, name: string) => edit(setPicked)((() => { const next = new Map(picked); if (!next.delete(phone)) next.set(phone, name); return next; })());
  const nameOf = (phone: string) => picked.get(phone);
  const label = (phone: string) => [nameOf(phone), phoneLabel(phone)].filter(Boolean).join(" ");

  const send = async () => {
    const result = await sms.send();
    if (!result) return;
    if (result.failed.length > 0) {
      // Яваагүй хүмүүс л үлдэнэ: бусдад нь дахин илгээхгүй.
      const left = new Set(result.failed.map((row) => row.phone));
      setPicked((current) => new Map([...current].filter(([phone]) => left.has(phone))));
      setTyped([...left].filter((phone) => !picked.has(phone)).join(", "));
      return sms.setError(`${result.sent} хүнд илгээсэн, ${result.failed.length} хүнд яваагүй. ${result.failed.map((row) => `${label(row.phone)}: ${row.error}`).join(" ")}`);
    }
    setPicked(new Map());
    setTyped("");
    setText("");
    toast.success(`${result.sent} хүнд илгээлээ. ${smsToastForSend({ ...result, failed: 0 })?.message ?? smsStatusLabel("queued")}`);
  };

  const rows = (customers.data?.data ?? []).filter((customer) => customer.phone);
  const total = customers.data?.meta?.total ?? 0;
  const shown = new Set(rows.map((customer) => customer.phone));
  const elsewhere = [...picked].filter(([phone]) => !shown.has(phone));
  const full = phones.length >= MAX_PHONES;
  const busy = progress !== null;
  return (
    <div>
      <PageHead title="SMS илгээх" back={{ label: "Цэс", href: "/workspace/leasing/menu", phone: true }} />
      <div className="grid items-start gap-3.5 lg:grid-cols-2 lg:gap-5">
        <Section title="Хэнд" aside={<span className={`tnum text-[15px] ${phones.length > MAX_PHONES ? "font-semibold text-danger" : "text-ink-2"}`}>{phones.length} / {MAX_PHONES} дугаар</span>}>
          <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
            <SearchField value={q} onChange={(value) => updateWorkspaceQuery({ q: value || null }, true)} maxLength={60} placeholder="Нэр, утас" />
            <div className="mt-3">
              {customers.error && <div className="mb-3"><ErrorNote onRetry={customers.reload}>{customers.error}</ErrorNote></div>}
              <Stale busy={customers.data !== null && !customers.fresh && !customers.error}>
                {customers.data === null ? !customers.error && <div aria-hidden className="flex flex-col gap-3">{Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-[46px]" />)}</div>
                  : rows.length === 0 ? <p className="m-0 border-y border-line py-4 text-[15px] text-ink-2">{q.trim() ? "Хайлтад тохирох хүн алга." : "Утастай хэрэглэгч алга."}</p>
                  : <ul aria-label="Хэрэглэгчид" className="m-0 max-h-[325px] list-none overflow-y-auto border-y border-line p-0">{rows.map((customer) => {
                    const phone = customer.phone!, on = picked.has(phone), able = isMobile(phone);
                    return (
                      <li key={customer.id} className="border-t border-line first:border-t-0">
                        <label className={`flex min-h-[58px] items-center gap-3 py-2 ${able ? "cursor-pointer" : ""}`}>
                          <input type="checkbox" checked={on} disabled={!customers.fresh || !able || (!on && full)} onChange={() => pick(phone, customerNameLabel(customer.name))} className="size-[26px] shrink-0 cursor-pointer accent-secondary disabled:cursor-default disabled:opacity-40" />
                          <span className="min-w-0 text-[17px] leading-[1.35] wrap-anywhere"><strong className="font-semibold">{customerNameLabel(customer.name)}</strong> <span className="tnum text-ink-2">{phoneLabel(phone)}</span>{!able && <span className="block text-[14px] text-ink-2">Мессеж авах дугаар биш.</span>}</span>
                        </label>
                      </li>
                    );
                  })}</ul>}
              </Stale>
              {total > SHOWN && customers.fresh && <p className="tnum mt-2 mb-0 text-[14px] text-ink-2">{total} хүнээс эхний {SHOWN} нь. Бусдыг нэр, утсаар нь хайна.</p>}
              {elsewhere.length > 0 && (
                <div className="mt-3">
                  <div className="mb-1.5 text-[15px] text-ink-2">Өмнө нь сонгосон</div>
                  <ul className="m-0 flex list-none flex-wrap gap-2 p-0">{elsewhere.map(([phone, name]) => <li key={phone} className="flex min-w-0 items-center rounded-[10px] bg-surface-2 pl-3 text-[15px]"><span className="tnum min-w-0 wrap-anywhere">{name} {phoneLabel(phone)}</span><IconButton label={`${name} хасах`} onClick={() => pick(phone, name)}><CloseIcon /></IconButton></li>)}</ul>
                </div>
              )}
            </div>
            <label className="mt-4 flex flex-col gap-1.5"><span className="text-[16px] font-semibold">Өөр дугаар нэмэх <span className="font-normal text-ink-2">(заавал биш)</span></span><Textarea rows={2} resize="y" value={typed} onChange={edit(setTyped)} placeholder="Таслалаар тусгаарлана" /></label>
          </fieldset>
          {other.phones.length > 0 && <p className="tnum mt-2 mb-0 text-[15px] leading-[1.45] text-ink-2">Зөв {other.phones.length} дугаар: {other.phones.map(phoneLabel).join(", ")}</p>}
          {other.invalid.length > 0 && <p className="mt-1 mb-0 text-[15px] leading-[1.45] font-medium wrap-anywhere text-danger">Буруу: {other.invalid.join(", ")}</p>}
          {(other.invalid.length > 0 || other.repeated) && other.phones.length > 0 && <Button size="sm" variant="ghost" className="mt-1 -ml-3.5" disabled={busy} onClick={() => edit(setTyped)(other.phones.join(", "))}>{other.invalid.length > 0 ? "Зөвийг нь үлдээх" : "Давхардсаныг хасах"}</Button>}
        </Section>

        <Section title="Юу гэж" className="lg:sticky lg:top-[95px]">
          <fieldset disabled={busy} className="m-0 min-w-0 border-0 p-0">
            <Field label="Мессеж"><Textarea rows={5} resize="y" value={text} onChange={edit(setText)} placeholder="Жишээ: itgel PH-XXXXXX төлбөрөө төлнө үү." /></Field>
          </fieldset>
          <p className={`tnum mt-1.5 mb-0 text-[14px] ${size.chars > MAX_CHARS ? "font-semibold text-danger" : "text-ink-2"}`}>{size.chars} / {MAX_CHARS} тэмдэгт{size.segments > 0 && `, ${size.segments} SMS`}. Кирилл 70, латин 160 тэмдэгт нэг SMS. Холбоос хасагдана.</p>
          {text.trim() && !draft && <div className="mt-4 rounded-[14px] rounded-tl-[4px] bg-primary-soft px-4 py-3 text-[16px] leading-[1.5] wrap-anywhere whitespace-pre-line">{text.trim()}</div>}
          <div className="mt-4 flex flex-col gap-3">
            {unfinished && (
              <Notice tone="warn" title="Өмнөх илгээлт бүрэн дуусаагүй">
                {text.trim() === unfinished.typed ? "Энэ бичвэрээр дахин илгээхэд аль хэдийн авсан хүнд давхар очихгүй. " : <>Өөр бичвэр бичвэл өмнөхийг авсан хүнд шинэ мессеж бас очно. <LinkButton className="max-sm:-my-2.5" disabled={busy} onClick={() => edit(setText)(unfinished.typed)}>Өмнөх бичвэрийг буцаах</LinkButton>, </>}
                <LinkButton className="max-sm:-my-2.5" disabled={busy} onClick={sms.forget}>Орхих</LinkButton>
              </Notice>
            )}
            {error && <ErrorNote>{error}</ErrorNote>}
            {progress && <p role="status" className="tnum m-0 text-[15px] font-semibold">SMS илгээж байна: {progress.completed} / {progress.total}</p>}
            {draft ? (
              <Confirm question={`${draft.phones.length} дугаарт SMS илгээх үү?`} yes="Тийм, илгээх" no="Болих" busyText="Илгээж байна…" onNo={sms.close} onYes={send}>
                <span className="tnum block">Нийт {draft.phones.length * draft.segments} SMS{draft.segments > 1 && `, дугаар бүрд ${draft.segments}`}. Үнэ нь манай системд бүртгэлгүй тул дүнг бодоогүй. Лизингийн дугаараас{draft.sender ? ` (${draft.sender})` : ""} явна.</span>
                <span className="mt-3 block rounded-[12px] bg-bg px-3.5 py-2.5 text-[16px] leading-[1.5] wrap-anywhere whitespace-pre-line text-ink">{draft.text}</span>
                <ul aria-label="Хүлээн авах хүмүүс" className="tnum mt-3 mb-0 max-h-52 list-none divide-y divide-line overflow-y-auto rounded-[10px] border border-line bg-bg p-0 text-ink">{draft.phones.map((phone) => <li key={phone} className="px-3 py-2 wrap-anywhere">{label(phone)}</li>)}</ul>
              </Confirm>
            ) : (
              <>
                {phones.length > 0 && size.segments > 0 && <p className="tnum m-0 text-[16px]"><strong>{phones.length} дугаар × {size.segments} SMS = {phones.length * size.segments} SMS</strong> <span className="text-ink-2">явна. Үнэ нь манай системд бүртгэлгүй тул дүнг бодоогүй.</span></p>}
                <Button size="bar" full disabled={missing !== null} busyText="Шалгаж байна…" onClick={() => sms.review(phones, text)}>Шалгах</Button>
                {missing && <p className="m-0 text-center text-[15px] text-ink-2">{missing}</p>}
              </>
            )}
          </div>
        </Section>
      </div>
    </div>
  );
}
