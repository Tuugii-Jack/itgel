"use client";

import { useState } from "react";
import { Pressable } from "@/components/ui";
import { CheckIcon, CopyIcon } from "@/components/ui/icons";

/** Захиалгын код: дарахад хуулна. */
export function CopyCode({ code }: { code: string }) {
  const [done, setDone] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      return; // Clipboard хаалттай — код нүдэн дээрээ харагдсаар байна.
    }
    setDone(true);
    setTimeout(() => setDone(false), 1500);
  };
  return (
    <Pressable
      onClick={copy}
      aria-label={`Захиалгын код ${code} хуулах`}
      className="tnum inline-flex min-h-11 items-center gap-2 rounded-full border border-primary-muted bg-bg px-3.5 text-[16px] font-semibold text-secondary active:bg-primary-soft"
    >
      {code}
      <span aria-live="polite" className="flex items-center">{done ? <><CheckIcon /><span className="sr-only">Хуулсан</span></> : <CopyIcon />}</span>
    </Pressable>
  );
}
