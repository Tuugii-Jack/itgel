import { Skeleton } from "@/components/ui";

const OrderRowsSkeleton = () => (
  <div>
    {[0, 1, 2].map((i) => (
      <div key={i} className="flex gap-3.5 border-t border-line py-4">
        <Skeleton className="size-[72px] shrink-0" />
        <div className="flex flex-1 flex-col gap-2"><Skeleton className="h-[26px] w-40" /><Skeleton className="h-5 w-3/5" /><Skeleton className="h-4 w-2/5" /></div>
      </div>
    ))}
  </div>
);

export function ProfileSkeleton() {
  return (
    <div role="status" aria-label="Ачаалж байна" className="mx-auto w-full max-w-[1200px] px-4 pt-[22px] pb-8 lg:px-6 lg:pt-11 lg:pb-20">
      <Skeleton className="h-9 w-56 lg:h-12 lg:w-80" />
      <Skeleton className="mt-2 mb-8 h-5 w-24" />
      <ProfileBodySkeleton />
    </div>
  );
}

/** Захиалга ирэхэд дээр нь мэдэгдэл нэмэгдэж болох тул доорхыг нь урьдчилж зурахгүй: дэлгэц үсрэхгүй. */
export const ProfileBodySkeleton = () => (
  <div role="status" aria-label="Захиалга ачаалж байна" className="lg:grid lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] lg:gap-[72px]">
    <div><Skeleton className="mb-4 h-6 w-36" /><OrderRowsSkeleton /></div>
    <div className="mt-8 lg:mt-0"><Skeleton className="mb-4 h-6 w-28" />{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="mb-2 h-14 w-full" />)}</div>
  </div>
);
