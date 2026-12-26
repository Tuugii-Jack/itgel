"use client";

import { useRef, useState } from "react";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { orderReplyLost } from "@/lib/orderAttempt";
import type { AdminBatch, AdminBatchDetail } from "@/types";

const grid = "grid gap-4 md:grid-cols-2 lg:grid-cols-3";
/** Утас, компьютерийн цаг серверийнхээс зөрж болно. */
const CLOCK_SLACK_MS = 10 * 60_000;

/** Шинэ багц «Зам дээр» шатнаас эхэлнэ. Алдаа гарвал бичсэн нь хэвээр. */
export function CreateBatch({ onCreated }: { onCreated: (batch: AdminBatch) => void }) {
  const [name, setName] = useState("");
  const [cargoRef, setCargoRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  /** Хариу нь ирээгүй анхны оролдлогын цаг: дахин дарахад үүссэн багцаа олно, хоёр дахь хоосон багц үүсгэхгүй. */
  const lostAt = useRef<number | null>(null);
  const create = async () => {
    setError(null);
    const body = { name: name.trim(), cargoRef: cargoRef.trim() || undefined };
    try {
      const since = lostAt.current;
      const made = since === null ? undefined : (await adminApi.batches({ q: body.name, pageSize: 20 })).data.find((batch) => batch.name === body.name && Date.parse(batch.createdAt) >= since - CLOCK_SLACK_MS);
      onCreated(made ?? await adminApi.createBatch(body));
    } catch (e) {
      if (orderReplyLost(e)) lostAt.current ??= Date.now();
      setError(orderReplyLost(e) ? "Хариу ирсэнгүй. Дахин дарахад давхар үүсэхгүй." : e instanceof ApiError ? e.message : "Багц үүсгэж чадсангүй.");
    }
  };
  return (
    <form className="pb-5" onSubmit={(event) => { event.preventDefault(); event.currentTarget.querySelector<HTMLButtonElement>("[data-save]")?.click(); }}>
      <div className={grid}>
        <Field label="Багцын нэр"><Input value={name} onChange={setName} maxLength={80} placeholder="Жишээ: 1-р сарын 1-р ачаа" /></Field>
        <Field label="Карго, тээврийн дугаар (заавал биш)"><Input value={cargoRef} onChange={setCargoRef} maxLength={80} /></Field>
      </div>
      <p className="mt-3 mb-0 text-[15px] text-ink-2">Багц «Зам дээр» шатнаас эхэлнэ. Дараа нь хаагдсан барааг сараар нь сонгож нэмнэ.</p>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      <Button data-save="" className="mt-4" busyText="Үүсгэж байна…" disabled={!name.trim()} onClick={create}>Үүсгэх</Button>
    </form>
  );
}

const dateInput = (iso: string | null) => (iso ? iso.slice(0, 10) : "");

export function EditBatch({ batch, onSaved, onClose }: { batch: AdminBatchDetail; onSaved: (updated: Partial<AdminBatchDetail>) => void; onClose: () => void }) {
  const [form, setForm] = useState({ name: batch.name, cargoRef: batch.cargoRef ?? "", deadline: dateInput(batch.deadline), etaFrom: dateInput(batch.etaFrom), etaTo: dateInput(batch.etaTo), weightKg: batch.weightKg?.toString() ?? "" });
  const [error, setError] = useState<string | null>(null);
  const field = (key: keyof typeof form) => ({ value: form[key], onChange: (value: string) => setForm((current) => ({ ...current, [key]: value })) });
  const save = async () => {
    setError(null);
    const weight = Number(form.weightKg);
    if (form.weightKg && !(Number.isFinite(weight) && weight >= 0)) return setError("Жинг тоогоор бичнэ үү.");
    try {
      onSaved(await adminApi.updateBatch(batch.id, { name: form.name.trim(), deadline: form.deadline || null, etaFrom: form.etaFrom || null, etaTo: form.etaTo || null, weightKg: form.weightKg ? weight : null, cargoRef: form.cargoRef.trim() || null }));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    }
  };
  return (
    <div className="p-4 lg:p-6">
      <div className={grid}>
        <Field label="Нэр"><Input {...field("name")} maxLength={80} /></Field>
        <Field label="Карго, тээврийн дугаар"><Input {...field("cargoRef")} maxLength={80} /></Field>
        <Field label="Жин (кг)"><Input {...field("weightKg")} inputMode="decimal" /></Field>
        <Field label="Захиалга хаагдах"><Input {...field("deadline")} type="date" /></Field>
        <Field label="Ирэх (эхлэх)"><Input {...field("etaFrom")} type="date" /></Field>
        <Field label="Ирэх (дуусах)"><Input {...field("etaTo")} type="date" /></Field>
      </div>
      <p className="mt-3 mb-0 text-[15px] text-ink-2">Хаагдах огноог өөрчлөхөд багцын бүх бараа, захиалсан хүмүүсийн ирэх огноо дагаж шинэчлэгдэнэ.</p>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      <div className="mt-4 flex gap-2"><Button disabled={!form.name.trim()} onClick={save}>Хадгалах</Button><Button variant="ghost" onClick={onClose}>Болих</Button></div>
    </div>
  );
}
