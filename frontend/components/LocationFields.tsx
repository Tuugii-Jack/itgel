"use client";

import { useMemo, useState } from "react";
import { Input, Pressable, ChoiceCard } from "@/components/ui";
import { useOnKeyChange } from "@/lib/syncKey";
import {
  AIMAGS,
  aimagDisplayName,
  aimagStoredName,
  inferDeliveryZone,
  type DeliveryZone,
} from "@/lib/locations";

/**
 * Хүргэлтийн байршил — эхлээд хот/аймаг, дараа нь дүүрэг эсвэл аймгийн нэр.
 */
export function LocationFields({
  cityDistricts,
  district,
  onDistrictChange,
  khoroo,
  onKhorooChange,
  readOnly = false,
}: {
  cityDistricts: readonly string[];
  district: string | null;
  onDistrictChange: (value: string | null) => void;
  khoroo: string;
  onKhorooChange: (value: string) => void;
  readOnly?: boolean;
}) {
  const inferred = inferDeliveryZone(district, cityDistricts);
  const [zone, setZone] = useState<DeliveryZone | null>(inferred);
  const [query, setQuery] = useState("");

  useOnKeyChange(inferred ?? "", () => {
    if (inferred) setZone(inferred);
  });

  const pickZone = (next: DeliveryZone) => {
    if (readOnly) return;
    setZone(next);
    setQuery("");
    if (inferred !== next) onDistrictChange(null);
  };

  const places = zone === "aimag" ? AIMAGS : cityDistricts;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [...places];
    return places.filter((name) => name.toLowerCase().includes(q));
  }, [places, query]);

  const selectedDisplay = district
    ? zone === "aimag"
      ? aimagDisplayName(district)
      : district
    : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <div className="text-[14px] text-ink-2">Хаашаа хүргүүлэх вэ</div>
        <div className="grid grid-cols-2 gap-2">
          <ChoiceCard selected={zone === "city"} title="Хот" disabled={readOnly} onSelect={() => pickZone("city")}>
            Улаанбаатар
          </ChoiceCard>
          <ChoiceCard selected={zone === "aimag"} title="Аймаг" disabled={readOnly} onSelect={() => pickZone("aimag")}>
            21 аймаг
          </ChoiceCard>
        </div>
      </div>

      {zone && (
        <div className="flex flex-col gap-2">
          <div className="text-[14px] text-ink-2">
            {zone === "city" ? "Дүүрэг" : "Аймаг"}
          </div>
          {places.length > 10 && !readOnly && (
            <Input
              value={query}
              onChange={setQuery}
              placeholder={zone === "city" ? "Дүүрэг хайх" : "Аймаг хайх"}
            />
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {filtered.map((name) => {
              const active = selectedDisplay === name;
              return (
                <Pressable
                  key={name}
                  disabled={readOnly}
                  onClick={() =>
                    onDistrictChange(
                      zone === "aimag" ? aimagStoredName(name) : name,
                    )
                  }
                  aria-pressed={active}
                  className={`min-h-12 rounded-[12px] border-2 px-2 text-[16px] font-semibold
                    ${active ? "border-secondary bg-primary-soft" : "border-[#d6d3d1] bg-bg active:bg-primary-soft"}`}
                >
                  {name}
                </Pressable>
              );
            })}
          </div>
          {filtered.length === 0 && (
            <p className="m-0 text-[13px] text-muted">Тохирох байршил олдсонгүй.</p>
          )}
        </div>
      )}

      {zone && (
        <div className="flex flex-col gap-2">
          <div className="text-[14px] text-ink-2">
            {zone === "city" ? "Хороо" : "Сум"}
          </div>
          <Input
            value={khoroo}
            onChange={onKhorooChange}
            placeholder={zone === "city" ? "Жишээ: 15-р хороо" : "Жишээ: 1-р сум"}
            disabled={readOnly}
          />
        </div>
      )}
    </div>
  );
}
