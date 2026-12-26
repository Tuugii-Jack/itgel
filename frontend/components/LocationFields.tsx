"use client";

import { Field, Input, Select } from "@/components/ui";
import { AIMAGS, aimagStoredName, inferDeliveryZone, khorooFor } from "@/lib/locations";

/** Хүргэлтийн байршил: дүүрэг эсвэл аймаг, дараа нь хороо эсвэл сум. */
export function LocationFields({ cityDistricts, district, onDistrictChange, khoroo, onKhorooChange, readOnly }: {
  cityDistricts: readonly string[];
  district: string | null;
  onDistrictChange: (value: string | null) => void;
  khoroo: string;
  onKhorooChange: (value: string) => void;
  readOnly?: boolean;
}) {
  // «Сүхбаатар» дүүрэг ч, аймаг ч бий: аймаг нь « аймаг» гэсэн төгсгөлтэй хадгалагддаг.
  const zone = district && cityDistricts.includes(district) ? "city" : inferDeliveryZone(district, cityDistricts);
  // Тохиргооноос хасагдсан дүүрэг хадгалагдсан байж болно: сонголт нь хоосон харагдахгүй.
  const known = !district || cityDistricts.includes(district) || AIMAGS.some((name) => aimagStoredName(name) === district);
  const change = (next: string | null) => {
    onDistrictChange(next);
    const kept = khorooFor(district, next, khoroo, cityDistricts);
    if (kept !== khoroo) onKhorooChange(kept);
  };
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Дүүрэг, аймаг">
        <Select value={district ?? ""} disabled={readOnly} onChange={(value) => change(value || null)}>
          <option value="">Сонгох</option>
          {!known && <option value={district!}>{district}</option>}
          <optgroup label="Улаанбаатар">{cityDistricts.map((name) => <option key={name} value={name}>{name}</option>)}</optgroup>
          <optgroup label="Аймаг">{AIMAGS.map((name) => <option key={name} value={aimagStoredName(name)}>{name}</option>)}</optgroup>
        </Select>
      </Field>
      <Field label={zone === "aimag" ? "Сум" : zone === "city" ? "Хороо" : "Хороо, сум"}>
        <Input value={khoroo} disabled={readOnly} onChange={onKhorooChange} placeholder={zone === "aimag" ? "Жишээ: 1-р сум" : "Жишээ: 5-р хороо"} />
      </Field>
    </div>
  );
}
