import type { ReactNode } from "react";
import { Panel } from "./shared";

/** Маягт, товч мэдээллийн хэсэг: гарчиг нь зураасгүй, доор нь тайлбартай. Жагсаалтад `Panel`-ийг гарчигтай нь хэрэглэнэ. */
export function Section({ title, hint, aside, children, className = "" }: { title: ReactNode; hint?: ReactNode; aside?: ReactNode; children?: ReactNode; className?: string }) {
  return (
    <Panel className={`min-w-0 px-4 py-4 lg:px-6 lg:pt-5 lg:pb-[22px] ${className}`}>
      <div className="mb-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h2 className="m-0 text-[19px] leading-tight font-bold tracking-[-0.015em] text-secondary lg:text-[20px]">{title}</h2>
          {hint && <p className="mt-1 mb-0 text-[15px] leading-[1.45] text-ink-2">{hint}</p>}
        </div>
        {aside}
      </div>
      {children}
    </Panel>
  );
}
