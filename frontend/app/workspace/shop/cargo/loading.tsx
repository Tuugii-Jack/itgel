import { DaysSkeleton } from "@/features/cargo/components/DayList";
import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div aria-hidden>
      <Skeleton className="mb-4 h-8 w-32 lg:mb-6 lg:h-9" />
      <div className="mb-2 grid grid-cols-4 gap-2 md:gap-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-[66px] rounded-[14px]" />)}</div>
      <Skeleton className="my-2.5 h-[52px]" />
      <DaysSkeleton />
    </div>
  );
}
