"use client";

import { useRef, useState } from "react";
import { MapPin, Plus } from "lucide-react";
import { CallButton, PageHead, Panel } from "@/components/admin/shared";
import { Button, Confirm, Empty, ErrorNote, Field, Input, Notice, Pressable, Skeleton, Stale } from "@/components/ui";
import { isFullAdmin } from "@/lib/admin-role";
import { useAdminSession } from "@/lib/admin-session";
import { adminApi, ApiError } from "@/lib/api";
import { phoneLabel } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { Courier, CourierBoard, CourierPlan } from "@/types";
import { messageOf, useCouriers } from "../hooks/useCouriers";
import { areasText } from "../utils";

const NAME_MAX = 60;
type Reload = () => Promise<void>;
/** Дэлгэцэнд харсан тоо энэ хооронд өөрчлөгдсөн: сервер шинэ төлөвлөгөөг хариундаа өгдөг. */
const newPlanOf = (e: unknown): CourierPlan | null => {
  const details = e instanceof ApiError ? (e.details as { code?: string; plan?: CourierPlan } | undefined) : undefined;
  return details?.code === "MOVES_CHANGED" ? details.plan ?? null : null;
};

/** Хүргэгчид: нэр, утас, хариуцах дүүрэг, аймаг. Нэг газар нэг л хүнд. */
export function CouriersPage() {
  const { user } = useAdminSession();
  const canWrite = isFullAdmin(user?.role);
  const { board, loading, error, load } = useCouriers();
  const active = board?.couriers.filter((row) => row.isActive) ?? [], resting = board?.couriers.filter((row) => !row.isActive) ?? [];
  const waiting = board?.unassigned.filter((row) => row.open > 0) ?? [], free = board?.unassigned.map((row) => row.place) ?? [];
  return (
    <div>
      <PageHead title="Хүргэгчид" back={{ label: "Хүргэлт", onClick: () => updateWorkspaceQuery({ tab: null }) }} />
      {error && <div className="mb-3.5"><ErrorNote onRetry={load}>{error}</ErrorNote></div>}
      <Stale busy={board !== null && loading && !error}>
        {board === null ? !error && <Skeleton className="h-[420px] rounded-[14px]" /> : (
          <div className="flex flex-col gap-3.5 lg:gap-5">
            {free.length > 0 && (
              <Notice tone="warn" title={waiting.length > 0 ? `${waiting.reduce((sum, row) => sum + row.open, 0)} хүргэлт хүргэгчгүй байна: ${waiting.map((row) => `${row.place} ${row.open}`).join(", ")}` : "Хүргэгчгүй газар байна"}>
                Хүргэгчгүй: {areasText(free, board.places.aimag)}. Энд сонгосон хүргэлт «Хуваарилаагүй» дотор орно.
              </Notice>
            )}
            {canWrite && <NewCourier load={load} />}
            {active.length === 0 ? <Panel><Empty>Хүргэгч алга. Нэр, утсыг нь бүртгээд дүүрэг онооно.</Empty></Panel>
              : <ul className="m-0 grid list-none grid-cols-1 gap-3.5 p-0 lg:gap-5">{active.map((row) => <CourierCard key={row.id} courier={row} board={board} canWrite={canWrite} locked={loading} load={load} />)}</ul>}
            {resting.length > 0 && (
              <details>
                <summary className="flex min-h-12 cursor-pointer items-center text-[16px] font-semibold text-secondary">Идэвхгүй {resting.length}</summary>
                <ul className="m-0 mt-1 flex list-none flex-col gap-2.5 p-0">{resting.map((row) => <Resting key={row.id} courier={row} canWrite={canWrite} load={load} />)}</ul>
              </details>
            )}
          </div>
        )}
      </Stale>
    </div>
  );
}

/** Нэг үйлдэл явж байхад дахин эхлэхгүй. Алдаа нь дарсан газрынхаа дэргэд. */
function useAction() {
  const [error, setError] = useState<string | null>(null);
  const locked = useRef(false);
  const run = async (work: () => Promise<void>) => {
    if (locked.current) return;
    locked.current = true;
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(messageOf(e, "Хадгалж чадсангүй."));
    } finally {
      locked.current = false;
    }
  };
  return { error, setError, run };
}

function PersonFields({ name, phone, onName, onPhone }: { name: string; phone: string; onName: (value: string) => void; onPhone: (value: string) => void }) {
  return (
    <>
      <div className="min-w-0 flex-1 basis-52"><Field label="Нэр"><Input value={name} onChange={onName} maxLength={NAME_MAX} autoComplete="off" /></Field></div>
      <div className="min-w-0 flex-1 basis-40"><Field label="Утас"><Input value={phone} onChange={onPhone} type="tel" inputMode="tel" maxLength={12} autoComplete="off" className="tnum" /></Field></div>
    </>
  );
}

function NewCourier({ load }: { load: Reload }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const { error, setError, run } = useAction();
  const add = () => run(async () => {
    await adminApi.createCourier({ name: name.trim(), phone: phone.trim() });
    setName("");
    setPhone("");
    toast.success("Хүргэгч бүртгэгдлээ. Одоо дүүргийг нь онооно уу.");
    await load();
  });
  const edit = (set: (value: string) => void) => (value: string) => { setError(null); set(value); };
  return (
    <Panel className="p-4 lg:px-6 lg:pt-5 lg:pb-[22px]">
      <h2 className="m-0 mb-3 text-[18px] font-bold text-secondary">Шинэ хүргэгч</h2>
      <div className="flex flex-wrap items-end gap-2.5">
        <PersonFields name={name} phone={phone} onName={edit(setName)} onPhone={edit(setPhone)} />
        <Button className="min-h-[52px]!" busyText="Нэмж байна…" disabled={!name.trim() || !phone.trim()} onClick={add}><Plus className="size-5" aria-hidden />Нэмэх</Button>
      </div>
      <p className="mt-2.5 mb-0 text-[15px] text-ink-2">Зөвхөн хуваарилалтад хэрэглэнэ. Сайт руу нэвтрэх эрх үүсэхгүй.</p>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </Panel>
  );
}

function CourierCard({ courier, board, canWrite, locked, load }: { courier: Courier; board: CourierBoard; canWrite: boolean; locked: boolean; load: Reload }) {
  const toast = useToast();
  const [open, setOpen] = useState<"" | "edit" | "areas" | "leave">("");
  const [name, setName] = useState(courier.name);
  const [phone, setPhone] = useState(courier.phone);
  const [plan, setPlan] = useState<CourierPlan | null>(null);
  const { error, setError, run } = useAction();
  const show = (next: typeof open) => { setError(null); setPlan(null); setName(courier.name); setPhone(courier.phone); setOpen(next === open ? "" : next); };
  const save = () => run(async () => {
    await adminApi.updateCourier(courier.id, { name: name.trim(), phone: phone.trim() });
    setOpen("");
    toast.success("Хадгаллаа.");
    await load();
  });
  const askLeave = () => run(async () => { setPlan(await adminApi.previewCourier(courier.id, { leaving: true })); setOpen("leave"); });
  const leave = () => run(async () => {
    try {
      await adminApi.updateCourier(courier.id, { isActive: false, expected: plan!.total });
    } catch (e) {
      const next = newPlanOf(e);
      if (next) setPlan(next);
      throw e;
    }
    toast.success(`${courier.name} идэвхгүй боллоо.`);
    await load();
  });
  return (
    <li className="min-w-0 rounded-[14px] border border-line bg-bg p-4 lg:px-6 lg:py-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-[18px] leading-tight font-bold wrap-anywhere">{courier.name}</div>
          <div className="tnum mt-0.5 text-[16px] text-ink-2">{phoneLabel(courier.phone)}</div>
        </div>
        <CallButton name={courier.name} phone={courier.phone} className="size-[48px]" />
      </div>
      <div className={`mt-2.5 flex items-start gap-2 text-[16px] leading-[1.45] ${courier.areas.length > 0 ? "" : "font-semibold text-warn"}`}><MapPin className="mt-0.5 size-[18px] shrink-0 text-ink-2" aria-hidden /><span className="min-w-0 wrap-anywhere">{areasText(courier.areas, board.places.aimag) || "Дүүрэг оноогоогүй"}</span></div>
      <div className="tnum mt-1 text-[15px] text-ink-2">{courier.open > 0 ? `${courier.open} хүргэлт хүлээж байна` : "Хүлээж байгаа хүргэлтгүй"}{courier.out ? `, ${courier.out} нь түүнд өгөгдсөн` : ""}</div>
      {canWrite && (
        <div className="mt-3 flex flex-wrap gap-2">
          <Button size="sm" variant={open === "areas" ? "primary" : "soft"} aria-expanded={open === "areas"} disabled={locked} onClick={() => show("areas")}>Дүүрэг оноох</Button>
          <Button size="sm" variant="outline" aria-expanded={open === "edit"} disabled={locked} onClick={() => show("edit")}>Нэр, утас</Button>
          <Button size="sm" variant="ghost" busyText="Шалгаж байна…" disabled={locked || open === "leave"} onClick={askLeave}>Идэвхгүй болгох</Button>
        </div>
      )}
      {open === "edit" && (
        <div className="mt-3 flex flex-wrap items-end gap-2.5 border-t border-line pt-3">
          <PersonFields name={name} phone={phone} onName={(value) => { setError(null); setName(value); }} onPhone={(value) => { setError(null); setPhone(value); }} />
          <Button className="min-h-[52px]!" busyText="Хадгалж байна…" disabled={!name.trim() || !phone.trim()} onClick={save}>Хадгалах</Button>
        </div>
      )}
      {open === "areas" && <AreaEditor courier={courier} board={board} load={load} onClose={() => setOpen("")} />}
      {open === "leave" && plan && (
        <div className="mt-3"><Confirm danger question={`«${courier.name}» хүргэгчийг идэвхгүй болгох уу?`} yes="Тийм, идэвхгүй болгох" busyText="Хадгалж байна…" onNo={() => setOpen("")} onYes={leave}><LeaveText plan={plan} board={board} /></Confirm></div>
      )}
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </li>
  );
}

function LeaveText({ plan, board }: { plan: CourierPlan; board: CourierBoard }) {
  const places = plan.changes.map((change) => change.place), loose = plan.changes.reduce((sum, change) => sum + change.deliveries, 0);
  return (
    <span className="tnum">
      {places.length > 0 && <span className="block">{areasText(places, board.places.aimag)} хүргэгчгүй болно.</span>}
      {loose > 0 && <span className="block">{loose} хүргэлт «Хуваарилаагүй» болно.</span>}
      {plan.chosen > 0 && <span className="block">Гараар түүнд өгсөн {plan.chosen} хүргэлт дүүргийнхээ хүргэгчид шилжинэ.</span>}
      <span className="block">Өмнөх хүргэлтийн түүх, нэр нь хэвээр үлдэнэ.</span>
    </span>
  );
}

/** Хүргэлт шилжих эсвэл өөр хүнээс дүүрэг авах бол эхлээд харуулж асууна. */
function AreaEditor({ courier, board, load, onClose }: { courier: Courier; board: CourierBoard; load: Reload; onClose: () => void }) {
  const toast = useToast();
  const [places, setPlaces] = useState<ReadonlySet<string>>(() => new Set(courier.areas));
  const [plan, setPlan] = useState<CourierPlan | null>(null);
  const { error, setError, run } = useAction();
  const owners = new Map(board.couriers.flatMap((row) => row.areas.map((place) => [place, row] as const)));
  const { city, aimag } = board.places, allAimags = aimag.every((place) => places.has(place));
  const kept = courier.areas.filter((place) => !city.includes(place) && !aimag.includes(place));
  const change = (next: Iterable<string>) => { setError(null); setPlan(null); setPlaces(new Set(next)); };
  const toggle = (place: string) => change(places.has(place) ? [...places].filter((row) => row !== place) : [...places, place]);
  const same = places.size === courier.areas.length && courier.areas.every((place) => places.has(place));
  const store = async (expected: number) => {
    try {
      await adminApi.setCourierAreas(courier.id, [...places], expected);
    } catch (e) {
      const next = newPlanOf(e);
      if (next) setPlan(next);
      throw e;
    }
    toast.success(expected > 0 ? `Хадгаллаа. ${expected} хүргэлт шилжлээ.` : "Хадгаллаа.");
    onClose();
    await load();
  };
  const ask = () => run(async () => {
    const next = await adminApi.previewCourier(courier.id, { places: [...places] });
    if (next.total > 0 || next.changes.some((row) => row.from && row.from.id !== courier.id)) return setPlan(next);
    await store(0);
  });
  const chip = (place: string) => {
    const on = places.has(place), owner = owners.get(place), other = owner && owner.id !== courier.id ? owner.name : null;
    return (
      <Pressable key={place} aria-pressed={on} onClick={() => toggle(place)} className={`min-h-11 rounded-[12px] border-2 px-3.5 py-1.5 text-left text-[15px] leading-tight font-semibold ${on ? "border-secondary bg-primary-soft" : "border-line bg-bg active:bg-primary-soft"}`}>
        <span className="block">{place}</span>
        {other && <span className={`block text-[13px] font-medium ${on ? "text-warn" : "text-ink-2"}`}>{on ? `Одоо ${other}` : other}</span>}
      </Pressable>
    );
  };
  return (
    <div className="mt-3 border-t border-line pt-3">
      <div className="mb-1.5 text-[15px] font-semibold text-ink-2">Дүүрэг</div>
      <div className="flex flex-wrap gap-2">{[...city, ...kept].map(chip)}</div>
      <div className="mt-4 mb-1.5 flex flex-wrap items-center justify-between gap-2"><span className="text-[15px] font-semibold text-ink-2">Аймаг</span><Button size="sm" variant="outline" onClick={() => change(allAimags ? [...places].filter((place) => !aimag.includes(place)) : [...places, ...aimag])}>{allAimags ? "Бүх аймгийг хасах" : "Бүх аймгийг сонгох"}</Button></div>
      <details open={!allAimags && aimag.some((place) => places.has(place))}>
        <summary className="flex min-h-11 cursor-pointer items-center text-[15px] font-semibold text-secondary">{allAimags ? "Бүх аймаг сонгосон" : aimag.some((place) => places.has(place)) ? `${aimag.filter((place) => places.has(place)).length} аймаг сонгосон` : "Нэг нэгээр нь сонгох"}</summary>
        <div className="flex flex-wrap gap-2">{aimag.map(chip)}</div>
      </details>
      <div className="mt-4">
        {plan ? (
          <Confirm question={plan.total > 0 ? `${plan.total} хүргэлт шилжинэ. Хадгалах уу?` : "Дүүргийг өөр хүргэгчээс авах уу?"} yes="Тийм, хадгалах" busyText="Хадгалж байна…" onNo={() => { setError(null); setPlan(null); }} onYes={() => run(() => store(plan.total))}>
            <ul className="tnum m-0 list-none p-0">{plan.changes.map((row) => <li key={row.place}>{row.place}: {row.from?.name ?? "хүргэгчгүй"} → {row.to?.name ?? "хүргэгчгүй"}{row.deliveries > 0 && `, ${row.deliveries} хүргэлт`}</li>)}</ul>
            {plan.staying > 0 && <span className="tnum mt-1 block">Гараар сонгосон {plan.staying} хүргэлт хэвээр үлдэнэ.</span>}
          </Confirm>
        ) : <div className="flex flex-wrap gap-2"><Button disabled={same} busyText="Шалгаж байна…" onClick={ask}>Хадгалах</Button><Button variant="ghost" onClick={onClose}>Болих</Button></div>}
      </div>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </div>
  );
}

function Resting({ courier, canWrite, load }: { courier: Courier; canWrite: boolean; load: Reload }) {
  const toast = useToast();
  const { error, run } = useAction();
  return (
    <li className="rounded-[14px] border border-line bg-bg p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="min-w-0"><span className="block text-[17px] font-semibold wrap-anywhere">{courier.name}</span><span className="tnum block text-[15px] text-ink-2">{phoneLabel(courier.phone)}</span></span>
        {canWrite && <Button size="sm" variant="outline" busyText="Хадгалж байна…" onClick={() => run(async () => { await adminApi.updateCourier(courier.id, { isActive: true }); toast.success(`${courier.name} идэвхтэй боллоо. Дүүргийг нь онооно уу.`); await load(); })}>Идэвхжүүлэх</Button>}
      </div>
      {error && <div className="mt-3"><ErrorNote>{error}</ErrorNote></div>}
    </li>
  );
}
