import { DaysSkeleton } from "@/features/cargo/components/DayList";
import { Skeleton } from "@/components/ui";

export default function Loading() {
  return (
    <div aria-hidden>
      <Skeleton className="mb-4 h-8 w-40 lg:mb-6 lg:h-9" />
      <Skeleton className="mb-2 h-11 w-72" />
      <Skeleton className="my-2.5 h-[52px]" />
      <DaysSkeleton />
    </div>
  );
}
