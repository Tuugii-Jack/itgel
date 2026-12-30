"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { Badge, Button, Confirm, ErrorNote, Field, Input, Select, Skeleton, type Tone } from "@/components/ui";
import { LoginPhoneForm, LoginPhoneList } from "@/features/auth/components/LoginPhoneForm";
import { ROLE_LABEL } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { recentInline } from "@/lib/format";
import { useToast } from "@/lib/toast";
import type { AdminStaffUser } from "@/types";
import type { StaffList } from "../useStaff";

type NewRole = "STAFF" | "LEASING";
const ACCESS: Record<NewRole, string> = { STAFF: "Захиалга, олголт, хүргэлт. Тайлан, данс харахгүй", LEASING: "Зөвхөн лизинг" };
const ROLE_TONE: Record<AdminStaffUser["role"], Tone> = { ADMIN: "brand", OWNER: "brand", STAFF: "info", LEASING: "info" };

export function StaffSection({ staff }: { staff: StaffList }) {
  const [adding, setAdding] = useState(false);
  /** Нэвтрэх утас нэмж буй ажилтан. Шинээр нэмсэн хүнийх шууд нээгдэнэ: утасгүй бол нэвтэрч чадахгүй. */
  const [phoneOf, setPhoneOf] = useState<string | null>(null);
  const { rows, error, load, put } = staff;
  return (
    <Section title="Ажилтнууд" hint="Утасны дугаараараа, SMS кодоор нэвтэрнэ." aside={<Button size="sm" variant={adding ? "outline" : "primary"} aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? "Болих" : <><Plus className="size-5" aria-hidden />Ажилтан нэмэх</>}</Button>}>
      <div hidden={!adding}><AddStaff onAdded={(row) => { put(row); setAdding(false); setPhoneOf(row.id); }} onUnknown={load} /></div>
      {error && <ErrorNote onRetry={load}>{error}</ErrorNote>}
      {!rows ? !error && <Skeleton className="h-[260px]" /> : <ul className="m-0 list-none p-0">{rows.map((row) => <StaffRow key={row.id} row={row} open={phoneOf === row.id} onPhone={() => setPhoneOf(phoneOf === row.id ? null : row.id)} put={put} />)}</ul>}
    </Section>
  );
}

function StaffRow({ row, open, onPhone, put }: { row: AdminStaffUser; open: boolean; onPhone: () => void; put: (row: AdminStaffUser) => void }) {
  const { user } = useAdminSession();
  const toast = useToast();
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [added, setAdded] = useState<string[] | null>(null);
  const [leaving, setLeaving] = useState(false);
  const me = user?.id === row.id;
  /** Өөрийнхөө бүх төхөөрөмжөөс «Гарах» товчоор гарна. Зогссон хүний нэвтрэлт аль хэдийн хаагдсан. */
  const removable = user?.role === "OWNER" && !me && row.isActive;
  const helper = row.role === "STAFF" || row.role === "LEASING";
  const change = async () => {
    setError(null);
    try {
      put(await adminApi.updateStaffUser(row.id, { isActive: !row.isActive }));
      toast.success(row.isActive ? `${row.name}: зогсоолоо.` : `${row.name}: сэргээлээ.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Шинэчилж чадсангүй.");
    }
    setAsking(false);
  };
  const signOut = async () => {
    setError(null);
    try {
      await adminApi.revokeStaffSessions(row.id);
      toast.success(`${row.name}: бүх төхөөрөмжөөс гаргалаа.`);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Гаргаж чадсангүй.");
    }
    setLeaving(false);
  };
  const facts = row.isActive
    ? [helper && ACCESS[row.role as NewRole], row.lastLoginAt && `Сүүлд ${recentInline(row.lastLoginAt)}`].filter(Boolean).join(". ")
    : "Зогсоосон. Нэвтэрч чадахгүй";
  return (
    <li data-staff={row.id} className="border-t border-line py-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="min-w-0 flex-1 basis-[240px]">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[17px] font-bold"><span className="min-w-0 wrap-anywhere">{row.name}</span><Badge tone={row.isActive ? ROLE_TONE[row.role] : "neutral"}>{row.role === "ADMIN" ? "Үндсэн админ" : ROLE_LABEL[row.role] ?? row.role}</Badge></div>
          {facts && <div className="mt-0.5 text-[15px] text-ink-2">{facts}</div>}
          <div className="text-[15px] text-ink-2 wrap-anywhere">{row.email}{!row.hasLoginPhone && <span className="font-semibold text-warn">, нэвтрэх утасгүй</span>}</div>
        </div>
        {(me || helper || removable) && (
          <div className="flex flex-wrap gap-1.5">
            {(me || helper) && <Button size="sm" variant="outline" aria-expanded={open} onClick={onPhone}>Нэвтрэх утас</Button>}
            {removable && <Button size="sm" variant="outline" disabled={asking || leaving} onClick={() => { setError(null); setLeaving(true); }}>Бүх төхөөрөмжөөс гаргах</Button>}
            {helper && <Button size="sm" variant="ghost" disabled={asking || leaving} onClick={() => { setError(null); setAsking(true); }}>{row.isActive ? "Зогсоох" : "Сэргээх"}</Button>}
          </div>
        )}
      </div>
      {asking && (
        <div className="mt-3">
          <Confirm question={row.isActive ? `${row.name}: зогсоох уу?` : `${row.name}: сэргээх үү?`} danger={row.isActive} yes={row.isActive ? "Тийм, зогсоох" : "Тийм, сэргээх"} busyText={row.isActive ? "Зогсоож байна…" : "Сэргээж байна…"} onNo={() => setAsking(false)} onYes={change}>
            {row.isActive ? "Нээлттэй байгаа бүх төхөөрөмжөөс нь шууд гарна, дахин нэвтэрч чадахгүй. Дараа сэргээж болно." : "Өмнөх эрх, нэвтрэх утсаараа дахин нэвтэрнэ."}
          </Confirm>
        </div>
      )}
      {leaving && (
        <div className="mt-3">
          <Confirm question={`${row.name}: бүх төхөөрөмжөөс гаргах уу?`} danger yes="Тийм, гаргах" busyText="Гаргаж байна…" onNo={() => setLeaving(false)} onYes={signOut}>
            Утас, компьютер бүр дээрээ шууд гарна, хадгалаагүй зүйл нь алдагдаж болно. Эрх нь хэвээр: SMS кодоор дахин нэвтэрч болно.
          </Confirm>
        </div>
      )}
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
      {open && (
        <div className="mt-3 rounded-[12px] border border-line bg-surface p-4">
          {me && <div className="mb-3.5"><LoginPhoneList phones={added ?? user?.loginPhones ?? []} /></div>}
          <LoginPhoneForm admin={me ? undefined : row} onAdded={(phones) => { setAdded(phones); put({ ...row, hasLoginPhone: true }); }} />
        </div>
      )}
    </li>
  );
}

function AddStaff({ onAdded, onUnknown }: { onAdded: (row: AdminStaffUser) => void; onUnknown: () => Promise<AdminStaffUser[] | null> }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<NewRole>("STAFF");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const edit = (set: (text: string) => void) => (text: string) => { set(text); setError(null); setAsking(false); };
  const ask = () => {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return setError("И-мэйл буруу байна. Жишээ: bat@itgelshop.mn");
    setError(null);
    setAsking(true);
  };
  const done = (row: AdminStaffUser) => {
    setName("");
    setEmail("");
    setRole("STAFF");
    toast.success(`${row.name} нэмэгдлээ. Одоо нэвтрэх утсыг нь нэмнэ үү.`);
    onAdded(row);
  };
  const create = async () => {
    const address = email.trim();
    try {
      // Нууц үгээр хэн ч нэвтрэхгүй: сервер талбар шаарддаг тул таамаглах боломжгүй утга өгнө.
      done(await adminApi.createStaffUser({ email: address, name: name.trim(), password: `${crypto.randomUUID()}Aa1`, role }));
    } catch (e) {
      // Хариу нь тасарсан ч бүртгэл үүссэн байж болно.
      const made = e instanceof ApiError && e.status === 0 ? (await onUnknown())?.find((row) => row.email === address.toLowerCase()) : undefined;
      if (made) done(made);
      else setError(e instanceof ApiError ? e.message : "Нэмж чадсангүй.");
    }
    setAsking(false);
  };
  return (
    <div className="mb-3.5 flex flex-col gap-3.5 rounded-[12px] border border-line bg-surface p-4">
      <div className="grid gap-3.5 md:grid-cols-3">
        <Field label="Нэр"><Input value={name} onChange={edit(setName)} maxLength={80} placeholder="Жишээ: С. Туяа" /></Field>
        <Field label="И-мэйл"><Input type="email" autoCapitalize="none" value={email} onChange={edit(setEmail)} placeholder="bat@itgelshop.mn" /></Field>
        <Field label="Эрх"><Select value={role} onChange={(value) => edit(() => setRole(value as NewRole))(value)}><option value="STAFF">Туслах админ</option><option value="LEASING">Лизингийн админ</option></Select></Field>
      </div>
      <p className="m-0 text-[14px] text-ink-2">{ACCESS[role]}.</p>
      {asking ? (
        <Confirm question={`${name.trim()}: ${ROLE_LABEL[role]!.toLowerCase()}аар нэмэх үү?`} yes="Тийм, нэмэх" busyText="Нэмж байна…" onNo={() => setAsking(false)} onYes={create}>{ACCESS[role]}. Дараа нь нэвтрэх утсыг нь нэмнэ.</Confirm>
      ) : <div><Button disabled={!name.trim() || !email.trim()} onClick={ask}>Бүртгэх</Button></div>}
      {error && <ErrorNote>{error}</ErrorNote>}
    </div>
  );
}
