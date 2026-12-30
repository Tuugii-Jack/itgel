"use client";

import { AskButton, Button } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { dayTimeLabel, money } from "@/lib/format";
import { useToast } from "@/lib/toast";
import { useState } from "react";
import type { ArrivedGood } from "@/types";
import { useCargoList } from "../hooks/useCargoList";
import { countText } from "../lib/cargo";
import { CargoDays } from "./DayList";
import { GoodRow, PeopleLink, SelectBar, Variants } from "./parts";

const NOTE: Record<ArrivedGood["source"], string> = { ARRIVAL: "", SWAP: "Бараа солиход орсон", OLD: "Ирэлт бүрийн бүртгэлээс өмнө ирсэн" };
export const undoneText = (done: { goods: number; pieces: number; told: number }): string => `Буцаалаа. ${done.pieces} ширхэг «Замд» боллоо.${done.told > 0 ? ` ${done.told} хүнд «бараа ирлээ» SMS явчихсан байгаа.` : ""}`;

/** 3. Ирэлт бүр нэг мөр: карго, тоо, буцаах. Зөвхөн тэр ирэлт буцна, өмнөх ирэлт хэвээр. */
export function ArrivedStage({ q, good, refresh, onMore, onSms }: { q: string; good: string; refresh: number; onMore: (roundId: string) => void; onSms: (arrivals: string[]) => Promise<unknown> }) {
  const toast = useToast();
  const list = useCargoList("arrived", q, good, refresh);
  const [failed, setFailed] = useState<Readonly<Record<string, string>>>({});
  const undo = async (row: ArrivedGood) => {
    setFailed({});
    try {
      toast.success(undoneText(await adminApi.undoCargoArrival({ groupId: row.groupId!, roundId: row.roundId })));
      list.pick([row], false);
      await list.load();
    } catch (e) {
      setFailed({ [row.id]: e instanceof ApiError ? e.message : "Буцааж чадсангүй." });
    }
  };
  const none = list.chosen.length === 0;
  return (
    <>
      <SelectBar every={list.all.length > 0 && list.all.every((one) => list.picks.has(one.id))} some={!none} locked={!list.fresh || list.all.length === 0} onAll={(on) => list.pick(list.all, on)} onClear={list.clear} q={q} placeholder="Барааны нэр" summary={countText(list.chosen)}>
        <Button size="bar" disabled={none} busyText="Нээж байна…" onClick={() => onSms(list.chosen.map((one) => one.id))} className="max-lg:w-full">{none ? "SMS рүү" : `SMS рүү, ${list.chosen.length} бараа`}</Button>
      </SelectBar>
      <CargoDays stage="arrived" list={list} good={good} empty="Ирсэн бараа алга."
        row={(row, id, focus) => <GoodRow key={id} name={row.name} image={row.image} picked={list.picks.has(id)} locked={!list.fresh} focus={focus} onPick={(on) => list.pick([row], on)}
          note={<>{[row.at && dayTimeLabel(row.at), row.by, NOTE[row.source]].filter(Boolean).join(", ")}{failed[id] && <span role="alert" className="block font-semibold text-danger">{failed[id]}</span>}</>}
          variants={<Variants rows={row.variants.map((variant) => ({ selections: variant.selections, qty: variant.qty, extra: variant.cargoFee > 0 ? `карго ${money(variant.cargoFee)}` : "каргогүй" }))} />} qty={`${row.qty} ш`} people={<PeopleLink roundId={row.roundId} name={row.name} people={row.people} />} onMore={() => onMore(row.roundId)}
          action={row.source === "ARRIVAL" && row.groupId && <AskButton size="sm" variant="outline" aria-label={`${row.name}: ирсэн болгосныг буцаах`} question={`${row.name}: ${row.qty} ширхгийг буцаах уу?`} detail="Зөвхөн энэ ирэлт буцаж «Замд» болно, каргог нь нэхэхгүй. Өмнөх ирэлт хэвээр." yes="Тийм, буцаах" busyText="Буцааж байна…" onYes={() => undo(row)}>Буцаах</AskButton>} />} />
    </>
  );
}
