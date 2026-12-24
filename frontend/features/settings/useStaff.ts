"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { adminApi, ApiError } from "@/lib/api";
import { deferEffect } from "@/lib/deferEffect";
import type { AdminStaffUser } from "@/types";

/** Ажилтны жагсаалт. `needed` болмогц нэг удаа татна: ажилтнууд, түүх хоёр хуваалцана. */
export function useStaff(needed: boolean) {
  const [rows, setRows] = useState<AdminStaffUser[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const requests = useRef(0);
  const load = useCallback(async () => {
    const request = ++requests.current;
    setError(null);
    try {
      const data = await adminApi.staffUsers();
      if (request === requests.current) setRows(data);
      return data;
    } catch (e) {
      if (request === requests.current) setError(e instanceof ApiError ? e.message : "Ачаалж чадсангүй.");
      return null;
    }
  }, []);
  useEffect(() => (needed ? deferEffect(() => { void load(); }) : undefined), [needed, load]);
  /** Хадгалсны хариугаар мөрийг нь солино, шинэ бол нэмнэ. Явж байсан хуучин уншилт үүнийг дарахгүй. */
  const put = useCallback((row: AdminStaffUser) => {
    requests.current++;
    setRows((prev) => (prev?.some((other) => other.id === row.id) ? prev.map((other) => (other.id === row.id ? row : other)) : [...(prev ?? []), row]));
  }, []);
  return { rows, error, load, put };
}
export type StaffList = ReturnType<typeof useStaff>;
