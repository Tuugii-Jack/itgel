"use client";

import { useCallback } from "react";
import { adminApi } from "@/lib/api";
import type { CargoStage } from "@/types";
import { useDayList } from "./useDayList";

/** «Хэвлэх», «Замд», «Ирсэн»-ий жагсаалт. Холбоосоор ирсэн `good` нь «Ирсэн»-д зөвхөн тэр барааны ирэлтүүд. */
export function useCargoList<S extends CargoStage>(stage: S, q: string, good: string, refresh: number) {
  const only = stage === "arrived" ? good || undefined : undefined;
  const fetchDays = useCallback((query: { q?: string; before?: string }) => adminApi.cargoDays(stage, { ...query, good: only }), [stage, only]);
  const fetchGoods = useCallback((ids: readonly string[]) => adminApi.cargoGoods(stage, ids), [stage]);
  return useDayList({ key: `${stage}/${only ?? ""}`, q, good, refresh, keepPicked: stage === "transit", fetchDays, fetchGoods });
}
