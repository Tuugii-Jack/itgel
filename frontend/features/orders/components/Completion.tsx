import { Notice } from "@/components/ui";
import type { AdminOrderDetail } from "@/types";
import { doneAt, gotBy, missingText } from "../lib/stage";

/** «Дууссан», эсвэл дуусахад юу дутууг нэг бүрчлэн. Гараар тэмдэглэдэггүй. */
export function Completion({ completion }: { completion: NonNullable<AdminOrderDetail["completion"]> }) {
  const { done, missing } = completion;
  if (done) return <Notice tone="ok" title={doneAt(completion)}>{gotBy(completion)}</Notice>;
  if (missing.length === 0) return null;
  return (
    <Notice tone={completion.handed ? "warn" : "info"} title={`Дуусахад ${missing.length} зүйл дутуу`}>
      <ul className="tnum m-0 list-none p-0">{missing.map((row, i) => <li key={i} className="wrap-anywhere">{missingText(row)}</li>)}</ul>
    </Notice>
  );
}
