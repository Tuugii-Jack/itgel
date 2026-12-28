import { Notice } from "@/components/ui";
import { customerNameLabel, dayLabel } from "@/lib/format";
import type { SwapWaiter } from "@/types";

/** Энэ өнгийг хүлээж байгаа хүмүүс, захиалсан дарааллаар. */
export function WaitingNotice({ waiting }: { waiting: SwapWaiter[] }) {
  if (waiting.length === 0) return null;
  return (
    <Notice tone="warn" title={`${waiting.length} хүн энэ өнгийг хүлээж байна`}>
      <ul className="tnum m-0 max-h-[40dvh] list-none overflow-y-auto p-0">
        {waiting.map((row, i) => <li key={i} className="wrap-anywhere">{customerNameLabel(row.name)}, {row.code}, {dayLabel(row.orderedAt)}-нд захиалсан, {row.qty} ширхэг</li>)}
      </ul>
    </Notice>
  );
}
