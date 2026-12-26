"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Section } from "@/components/admin/Section";
import { Button, ErrorNote, Notice } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { SmsUsage } from "./SmsUsage";

export function SmsSection() {
  const [result, setResult] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const check = async () => {
    setError(null);
    try {
      const { checked, delivered } = await adminApi.checkSmsDelivery();
      setResult(checked === 0 ? "Шалгах SMS алга." : `${checked} SMS шалгасан, ${delivered} нь хүрсэн.`);
    } catch (e) {
      setResult(null);
      setError(e instanceof ApiError ? e.message : "Хүргэлт шалгаж чадсангүй.");
    }
  };
  return (
    <Section title="SMS">
      <SmsUsage />
      <div className="flex flex-col items-start gap-3">
        <Button variant="outline" busyText="Шалгаж байна…" onClick={check}><RefreshCw className="size-5" aria-hidden />Хүргэлтийг дахин шалгах</Button>
        {result && <div className="w-full"><Notice tone="ok">{result}</Notice></div>}
        {error && <div className="w-full"><ErrorNote>{error}</ErrorNote></div>}
        <p className="m-0 text-[14px] leading-[1.45] text-ink-2">Зөвхөн хүрсэн эсэхийг шалгана, SMS дахин явуулахгүй. Өдөрт нэг удаа өөрөө шалгадаг.</p>
      </div>
    </Section>
  );
}
