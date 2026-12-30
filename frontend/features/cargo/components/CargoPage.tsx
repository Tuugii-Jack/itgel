"use client";

import { useState } from "react";
import { PageHead } from "@/components/admin/shared";
import { Button, ErrorNote, LinkButton, Notice, Pressable } from "@/components/ui";
import { adminApi, ApiError } from "@/lib/api";
import { createReadGuard } from "@/lib/readGuard";
import { useToast } from "@/lib/toast";
import { updateWorkspaceQuery, useWorkspaceQuery } from "@/lib/useWorkspaceQuery";
import type { CargoReceived } from "@/types";
import { CARGO_TABS, cargoTabOf, type CargoTab } from "../lib/cargo";
import { ArrivedStage, undoneText } from "./ArrivedStage";
import { GoodDialog } from "./GoodDialog";
import { PeopleStage } from "./PeopleStage";
import { PrintStage } from "./PrintStage";
import { TransitStage } from "./TransitStage";
import { WrongColour, type WrongTarget } from "./WrongColour";

const NOBODY: ReadonlySet<string> = new Set();
const go = (stage: CargoTab) => updateWorkspaceQuery({ stage: stage === "print" ? null : stage, q: null, good: null, filter: null });

/** «Ачаа»: хаагдсан бараа хэвлэгдэж, замд гарч, ирж, эздэдээ мэдэгдэх хүртэл. Аль алхам руу ч шууд орно. */
export function CargoPage() {
  const toast = useToast();
  const [stageRaw] = useWorkspaceQuery("stage");
  const [q] = useWorkspaceQuery("q", "", true);
  const [good] = useWorkspaceQuery("good");
  const stage = cargoTabOf(stageRaw);
  const [refresh, setRefresh] = useState(0);
  const again = () => setRefresh((n) => n + 1);
  /** Бараа нь өөр хэсэгт шилжсэн: холбоосоор нээснийг дуусгана, «алга» гэж андууруулахгүй. */
  const moved = () => { updateWorkspaceQuery({ good: null }, true); again(); };
  const [people, setPeople] = useState<ReadonlySet<string>>(NOBODY);
  const [detail, setDetail] = useState<string | null>(null);
  const [wrong, setWrong] = useState<WrongTarget | null>(null);
  /** Сая «Ирсэн» болгосон үйлдэл: бүхэлд нь буцааж болно. */
  const [received, setReceived] = useState<{ done: CargoReceived; arrivals: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Давхар даралтын сүүлийнх нь сая гарсан «Буцаах»-ыг дарахгүй. */
  const [guard] = useState(() => createReadGuard(700));

  const toSms = async (arrivals: string[]) => {
    setError(null);
    try {
      setPeople(new Set(await adminApi.cargoPeopleOf(arrivals)));
      go("sms");
      window.scrollTo({ top: 0 });
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Хүмүүсийг нь ачаалж чадсангүй.");
    }
  };
  const undo = async () => {
    if (!received || !guard.ready()) return;
    setError(null);
    try {
      toast.success(undoneText(await adminApi.undoCargoArrival({ groupId: received.done.groupId })));
      setReceived(null);
      again();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Буцааж чадсангүй.");
    }
  };
  const change = (next: CargoTab) => { setError(null); setPeople(NOBODY); go(next); };

  return (
    <>
      {wrong && <WrongColour target={wrong} onClose={() => setWrong(null)} onSaved={again} />}
      <div hidden={wrong !== null}>
        <PageHead title="Ачаа" />
        <nav aria-label="Ачааны алхам" className="mb-2 grid grid-cols-4 gap-2 md:gap-3">
          {CARGO_TABS.map(({ id, label }, i) => (
            <Pressable key={id} aria-current={stage === id ? "step" : undefined} onClick={() => change(id)}
              className={`flex min-h-[66px] flex-col items-center justify-center gap-1 rounded-[14px] border-2 px-1 md:flex-row md:gap-2.5 ${stage === id ? "border-secondary bg-primary-soft text-secondary" : "border-line bg-bg text-ink active:bg-primary-soft"}`}>
              <span className={`tnum grid size-6 place-items-center rounded-full text-[14px] font-bold md:size-7 ${stage === id ? "bg-secondary text-white" : "bg-surface-2 text-ink-2"}`}>{i + 1}</span>
              <span className="text-[16px] font-bold md:text-[18px]">{label}</span>
            </Pressable>
          ))}
        </nav>
        {received && (stage === "transit" || stage === "arrived") && (
          <div role="status" className="my-3">
            <Notice tone="ok" title={`${received.done.goods} бараа, ${received.done.pieces} ширхэг «Ирсэн» боллоо`} action={<span className="flex flex-wrap items-center gap-3"><Button size="sm" busyText="Нээж байна…" onClick={() => toSms(received.arrivals)}>SMS рүү</Button><Button size="sm" variant="outline" busyText="Буцааж байна…" onClick={undo}>Буцаах</Button><LinkButton onClick={() => { setReceived(null); setError(null); }}>Хаах</LinkButton></span>}>
              <span className="tnum">{received.done.people} хүний бараа.</span>
            </Notice>
          </div>
        )}
        {error && <div className="my-3"><ErrorNote>{error}</ErrorNote></div>}
        {stage === "print" ? <PrintStage key="print" q={q} good={good} refresh={refresh} />
          : stage === "transit" ? <TransitStage key="transit" q={q} good={good} refresh={refresh} onMore={setDetail} onReceived={(done, roundIds) => { setError(null); guard.arm(); setReceived({ done, arrivals: roundIds.map((id) => `${done.groupId}:${id}`) }); moved(); window.scrollTo({ top: 0 }); }} />
          : stage === "arrived" ? <ArrivedStage key="arrived" q={q} good={good} refresh={refresh} onMore={setDetail} onSms={toSms} />
          : <PeopleStage key="sms" q={q} refresh={refresh} picks={people} onPicks={setPeople} />}
      </div>
      {detail && <GoodDialog key={detail} roundId={detail} onClose={() => setDetail(null)} onChanged={again} onMoved={moved} onWrong={(target) => { setDetail(null); setWrong(target); }} />}
    </>
  );
}
