"use client";

import { useState } from "react";
import { Printer, Truck } from "lucide-react";
import { Button, ErrorNote } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { DEFAULT_PRODUCT_PRINT, printProductOrders, rowToPrintProduct } from "@/lib/printing/roundPrint";
import { updateWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import { useCargoList } from "../hooks/useCargoList";
import { chunksOf, countText, dayTitle } from "../lib/cargo";
import { CargoDays } from "./DayList";
import { Ahead, GoodRow, PeopleLink, SelectBar, Variants } from "./parts";
import { useShipFlow } from "./useShipFlow";

/** 1. Хаагдсан, замд гараагүй бараа. Хэвлээд «Замд» болгоно. */
export function PrintStage({ q, good, refresh }: { q: string; good: string; refresh: number }) {
  const list = useCargoList("print", q, good, refresh);
  const [error, setError] = useState<string | null>(null);
  const done = () => { updateWorkspaceQuery({ good: null }, true); list.clear(); return list.load(); };
  const flow = useShipFlow({ onChanged: done, onAgain: (plan) => begin(plan.how, plan.rows.map((row) => row.roundId)) });

  /** Тоо нь цаасан дээр гарах агшиндаа шинэ: нээлттэй байсан хуудасны хуучин тоогоор хэвлэхгүй. */
  const begin = async (how: "print" | "excel" | "pick", ids: string[]) => {
    setError(null);
    try {
      const rows = (await Promise.all(chunksOf(ids, 80).map((chunk) => adminApi.cargoGoods("print", chunk)))).flat();
      if (rows.length === 0) {
        setError("Сонгосон бараа энэ хэсэгт алга болсон. Жагсаалтаа шалгана уу.");
        return list.load();
      }
      if (how === "print") printProductOrders(rows.map(rowToPrintProduct), DEFAULT_PRODUCT_PRINT, { title: "Замд гараагүй бараа" });
      flow.start({ how, rows });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хэвлэж чадсангүй.");
    }
  };
  const ids = (rows: { id: string }[]) => rows.map((row) => row.id), none = list.chosen.length === 0;

  return (
    <>
      <SelectBar every={list.all.length > 0 && list.all.every((one) => list.picks.has(one.id))} some={!none} locked={!list.fresh || list.all.length === 0} onAll={(on) => list.pick(list.all, on)} onClear={list.clear} q={q} placeholder="Барааны нэр" summary={countText(list.chosen)}>
        <div className="flex gap-2.5 max-lg:grid max-lg:w-full max-lg:grid-cols-2">
          <Button size="bar" variant="outline" disabled={none} busyText="Ачаалж байна…" onClick={() => begin("pick", ids(list.chosen))} className={`max-lg:px-2! ${none ? "hidden!" : ""}`}><Truck className="size-5" aria-hidden />Замд болгох</Button>
          <Button size="bar" disabled={none} busyText="Хэвлэж байна…" onClick={() => begin("print", ids(list.chosen))} className="max-lg:px-2!"><Printer className="size-5" aria-hidden />{none ? "Хэвлэх" : `Хэвлэх, ${list.chosen.length}`}</Button>
        </div>
      </SelectBar>
      {error && <Ahead className="mb-3.5"><ErrorNote>{error}</ErrorNote></Ahead>}
      {flow.node}
      <CargoDays stage="print" list={list} good={good} empty="Хэвлэх бараа алга. Захиалга нь хаагдсан, замд гараагүй бараа энд гарна."
        action={(day) => <Button size="sm" variant="outline" aria-label={`${dayTitle("print", day.day)}: хэвлэх`} disabled={!list.fresh} busyText="" onClick={() => begin("print", ids(day.goods))}><Printer className="size-[18px]" aria-hidden />Хэвлэх</Button>}
        row={(row, id, focus) => <GoodRow key={id} name={row.name} image={row.image} picked={list.picks.has(id)} locked={!list.fresh} focus={focus} onPick={(on) => list.pick([{ id, qty: row.qty }], on)}
          note={(row.unpaidQty ?? 0) > 0 && `Тоонд ороогүй: ${row.unpaidQty} ш төлөөгүй.`} variants={<Variants rows={row.byVariant} />} qty={`${row.qty} ш`} people={<PeopleLink roundId={row.roundId} name={row.name} people={row.customerCount} />} />} />
    </>
  );
}
