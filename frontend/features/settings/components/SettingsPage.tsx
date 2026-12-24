"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { PageHead, Panel } from "@/components/admin/shared";
import { Button, ErrorNote, Pressable, Skeleton, Tabs } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import { useWide } from "@/lib/useWide";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { Settings } from "@/types";
import { SECTIONS, settingsChanges, settingsForm, withoutSaved, type SectionId, type SettingsEdits } from "../form";
import { useStaff } from "../useStaff";
import { AutomationSection, DeliverySection, PaymentSection, StoreSection, type Operator } from "./FormSections";
import { HistorySection } from "./HistorySection";
import { SmsSection } from "./SmsSection";
import { StaffSection } from "./StaffSection";

const isSection = (id: string): id is SectionId => SECTIONS.some((section) => section.id === id);
const labelOf = (id: SectionId) => SECTIONS.find((section) => section.id === id)!.label;
const FORMS: readonly SectionId[] = ["store", "payment", "delivery", "automation"];

export function SettingsPage() {
  const [raw, setSection] = useWorkspaceQuery("section", "store");
  const section = isSection(raw) ? raw : "store";
  const wide = useWide();
  const [saved, setSaved] = useState<Settings | null>(null);
  const [operators, setOperators] = useState<Operator[]>([]);
  const [edits, setEdits] = useState<SettingsEdits>({});
  const [error, setError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const requests = useRef(0);
  // Ажилтнууд, түүх нээгдсэн үедээ л татагдана. Нээсэн хэсэгт бичсэн зүйл өөр хэсэг рүү ороод ирэхэд хэвээр.
  const [opened, setOpened] = useState<ReadonlySet<SectionId>>(new Set([section]));
  if (!opened.has(section)) setOpened(new Set([...opened, section]));
  const staff = useStaff(opened.has("account") || opened.has("history"));

  const load = useCallback(async () => {
    const request = ++requests.current;
    setLoadError(null);
    try {
      const [data, people] = await Promise.all([adminApi.settings(), adminApi.leasingSettlementOperators().catch(() => null)]);
      if (request !== requests.current) return;
      setSaved(data);
      if (people) setOperators(people);
    } catch (e) {
      if (request === requests.current) setLoadError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
    }
  }, []);
  useEffect(() => deferEffect(() => { void load(); }), [load]);

  const form = saved && settingsForm(saved, edits);
  const changes = saved ? settingsChanges(saved, edits) : null;
  const dirty = Boolean(changes && changes.sections.length > 0);
  const patch = (next: SettingsEdits) => {
    setError(null);
    setEdits((prev) => ({ ...prev, ...next }));
  };
  const save = async () => {
    if (!changes || saving) return;
    if (changes.problem) return setError(changes.problem);
    setSaving(true);
    setError(null);
    try {
      const updated = await adminApi.updateSettings(changes.body);
      requests.current++;
      setSaved(updated);
      setEdits((now) => withoutSaved(now, edits));
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хадгалж чадсангүй.");
    } finally {
      setSaving(false);
    }
  };
  const revert = async () => {
    setEdits({});
    setError(null);
    await load();
  };

  const isForm = FORMS.includes(section);
  const unsaved = (id: SectionId) => Boolean(changes?.sections.includes(id));
  return (
    <div>
      <PageHead title="Тохиргоо" back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} />
      <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
        {wide ? (
          <Panel className="sticky top-[95px] p-2">
            <nav aria-label="Тохиргооны хэсэг">
              {SECTIONS.map(({ id, label }) => (
                <Pressable key={id} aria-pressed={id === section} onClick={() => setSection(id)} className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-[10px] px-4 text-left text-[16px] font-semibold ${id === section ? "bg-secondary-soft" : "hover:bg-surface-2"}`}>
                  {label}{unsaved(id) && <span title="Хадгалаагүй" className="size-2.5 shrink-0 rounded-full bg-warn" />}
                </Pressable>
              ))}
            </nav>
          </Panel>
        ) : <Tabs chips label="Тохиргооны хэсэг" className="-mx-4 px-4 md:-mx-6 md:px-6" items={SECTIONS} value={section} onChange={setSection} />}

        <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
          {loadError && <ErrorNote onRetry={load}>{loadError}</ErrorNote>}
          {isForm && !form && !loadError && <Skeleton className="h-[380px] rounded-[14px]" />}
          {form && section === "store" && <StoreSection form={form} patch={patch} />}
          {form && section === "payment" && <PaymentSection form={form} patch={patch} operators={operators} />}
          {form && section === "delivery" && <DeliverySection form={form} patch={patch} />}
          {form && section === "automation" && <AutomationSection form={form} patch={patch} onEditHours={() => setSection("payment")} />}
          {opened.has("account") && <div hidden={section !== "account"}><StaffSection staff={staff} /></div>}
          {opened.has("sms") && <div hidden={section !== "sms"}><SmsSection /></div>}
          {opened.has("history") && <div hidden={section !== "history"}><HistorySection staff={staff.rows ?? []} /></div>}

          {form && (isForm || dirty) && (
            <div data-bottom-bar className={`z-10 flex flex-wrap items-center gap-x-2 gap-y-2.5 rounded-[14px] border border-line bg-bg px-4 py-3.5 lg:px-6 ${dirty ? "sticky bottom-[calc(4.75rem+env(safe-area-inset-bottom))] lg:bottom-3" : ""}`}>
              {error && <div className="w-full"><ErrorNote>{error}</ErrorNote></div>}
              <span className="min-w-0 flex-1 basis-[104px] text-[15px] text-ink-2 lg:text-[16px]">{dirty ? `Хадгалаагүй: ${changes!.sections.map(labelOf).join(", ")}` : "Өөрчлөлт алга"}</span>
              <div className="flex gap-2">
                <Button variant="ghost" disabled={saving || !dirty} onClick={revert}>Буцаах</Button>
                <Button disabled={!dirty} onClick={save}>Хадгалах</Button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
