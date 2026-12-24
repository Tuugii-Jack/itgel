"use client";

import { useState } from "react";
import { VisibleCheck } from "@/components/admin/VisibleCheck";
import { ErrorNote } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { useToast } from "@/lib/toast";
import type { AdminAd } from "@/types";
import { hasImage } from "../ads";

/** Зарын «Харуулах» чагт. Алдаа нь тухайн зарынхаа доор бүтэн мөрөөр гарна (эцэг нь `flex-wrap`). */
export function AdVisible({ ad, onChanged, disabled }: { ad: AdminAd; onChanged: (ad: AdminAd) => void; disabled?: boolean }) {
  const toast = useToast();
  const [error, setError] = useState<string | null>(null);
  const toggle = async () => {
    setError(null);
    try {
      onChanged(await adminApi.updateAd(ad.id, { isActive: !ad.isActive }));
      toast.success(ad.isActive ? "Зар нуугдлаа." : "Зар дэлгүүрт гарлаа.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Солиж чадсангүй.");
    }
  };
  return (
    <>
      {/* Зураггүй ноорог гарвал хэрэглэгчид хоосон зураг харагдана. */}
      <VisibleCheck checked={ad.isActive} label="Харуулах" disabled={disabled || (!hasImage(ad) && !ad.isActive)} onChange={toggle} />
      {error && <div className="order-last w-full"><ErrorNote>{error}</ErrorNote></div>}
    </>
  );
}
