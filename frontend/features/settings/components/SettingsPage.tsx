"use client";

import { useCallback, useState } from "react";
import { PageHead } from "@/components/admin/shared";
import { ErrorNote, Skeleton } from "@/components/ui";
import { adminApi } from "@/lib/api";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { SECTIONS, settingsChanges, settingsForm, type SectionId } from "../form";
import { useSavedForm } from "../useSavedForm";
import { useStaff } from "../useStaff";
import { AutomationSection, DeliverySection, PaymentSection, StoreSection, type Operator } from "./FormSections";
import { HistorySection } from "./HistorySection";
import { SaveBar, SettingsNav } from "./SettingsFrame";
import { SmsSection } from "./SmsSection";
import { StaffSection } from "./StaffSection";

const isSection = (id: string): id is SectionId => SECTIONS.some((section) => section.id === id);
const labelOf = (id: SectionId) => SECTIONS.find((section) => section.id === id)!.label;
const FORMS: readonly SectionId[] = ["store", "payment", "delivery", "automation"];

export function SettingsPage() {
  const [raw, setSection] = useWorkspaceQuery("section", "store");
  const section = isSection(raw) ? raw : "store";
  const [operators, setOperators] = useState<Operator[]>([]);
  // Ажилтнууд, түүх нээгдсэн үедээ л татагдана. Нээсэн хэсэгт бичсэн зүйл өөр хэсэг рүү ороод ирэхэд хэвээр.
  const [opened, setOpened] = useState<ReadonlySet<SectionId>>(new Set([section]));
  if (!opened.has(section)) setOpened(new Set([...opened, section]));
  const staff = useStaff(opened.has("account") || opened.has("history"));

  const load = useCallback(async () => {
    const [data, people] = await Promise.all([adminApi.settings(), adminApi.leasingSettlementOperators().catch(() => null)]);
    if (people) setOperators(people);
    return data;
  }, []);
  const page = useSavedForm(load, adminApi.updateSettings, settingsChanges);
  const { saved, edits, changes, dirty, loadError, patch, reload } = page;
  const form = saved && settingsForm(saved, edits);

  const isForm = FORMS.includes(section);
  return (
    <div>
      <PageHead title="Тохиргоо" back={{ label: "Цэс", href: "/workspace/shop/menu", phone: true }} />
      <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
        <SettingsNav items={SECTIONS} value={section} onChange={setSection} unsaved={(id) => Boolean(changes?.sections.includes(id))} />

        <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
          {loadError && <ErrorNote onRetry={reload}>{loadError}</ErrorNote>}
          {isForm && !form && !loadError && <Skeleton className="h-[380px] rounded-[14px]" />}
          {form && section === "store" && <StoreSection form={form} patch={patch} />}
          {form && section === "payment" && <PaymentSection form={form} patch={patch} operators={operators} />}
          {form && section === "delivery" && <DeliverySection form={form} patch={patch} />}
          {form && section === "automation" && <AutomationSection form={form} patch={patch} onEditHours={() => setSection("payment")} />}
          {opened.has("account") && <div hidden={section !== "account"}><StaffSection staff={staff} /></div>}
          {opened.has("sms") && <div hidden={section !== "sms"}><SmsSection /></div>}
          {opened.has("history") && <div hidden={section !== "history"}><HistorySection staff={staff.rows ?? []} /></div>}

          {form && (isForm || dirty) && <SaveBar form={page} names={changes!.sections.map(labelOf).join(", ")} />}
        </div>
      </div>
    </div>
  );
}
