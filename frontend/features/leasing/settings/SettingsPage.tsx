"use client";

import { PageHead } from "@/components/admin/shared";
import { ErrorNote, Skeleton } from "@/components/ui";
import { SaveBar, SettingsNav } from "@/features/settings/components/SettingsFrame";
import { useSavedForm } from "@/features/settings/useSavedForm";
import { leasingApi } from "@/lib/api";
import { useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { leasingChanges, leasingForm, SECTIONS, type SectionId } from "./form";
import { ContactSection, CopySection, PaymentSection, PreviewSection, SmsSection, TermsSection } from "./Sections";

const labelOf = (id: SectionId) => SECTIONS.find((section) => section.id === id)!.label;

/** Лизингийн тохиргоо: шимтгэл, хуваарь, холбоо барих, данс, нөхцөл, SMS загвар. */
export function LeasingSettingsPage() {
  const [raw, setSection] = useWorkspaceQuery("section", "terms");
  const section: SectionId = SECTIONS.find((entry) => entry.id === raw)?.id ?? "terms";
  const page = useSavedForm(leasingApi.settings, leasingApi.updateSettings, leasingChanges);
  const { saved, edits, changes, dirty, loadError, patch, reload } = page;
  const form = saved && leasingForm(saved, edits);
  return (
    <div>
      <PageHead title="Лизингийн тохиргоо" back={{ label: "Цэс", href: "/workspace/leasing/menu", phone: true }} />
      <div className="grid grid-cols-1 items-start gap-3.5 lg:grid-cols-[230px_minmax(0,1fr)] lg:gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
        <SettingsNav items={SECTIONS} value={section} onChange={setSection} unsaved={(id) => Boolean(changes?.sections.includes(id))} />
        <div className="flex min-w-0 flex-col gap-3.5 lg:gap-5">
          {loadError && <ErrorNote onRetry={reload}>{loadError}</ErrorNote>}
          {!form && !loadError && <Skeleton className="h-[420px] rounded-[14px]" />}
          {form && section === "terms" && <TermsSection form={form} patch={patch} suggested={saved.suggestedFeeTiers} />}
          {form && section === "contact" && <ContactSection form={form} patch={patch} />}
          {form && section === "payment" && <PaymentSection form={form} patch={patch} admin={saved.settlementAdmin} />}
          {form && section === "copy" && <CopySection form={form} patch={patch} />}
          {form && section === "sms" && <SmsSection form={form} patch={patch} />}
          {form && section === "preview" && <PreviewSection form={form} />}
          {form && (section !== "preview" || dirty) && <SaveBar form={page} names={changes!.sections.map(labelOf).join(", ")} />}
        </div>
      </div>
    </div>
  );
}
