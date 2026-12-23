"use client";

import Link from "next/link";
import { workspaceSectionsFor } from "@/lib/admin-role";

export function WorkspaceChooser({
  role,
  destinations,
}: {
  role?: string | null;
  destinations?: string[] | null;
}) {
  const sections = workspaceSectionsFor(role, destinations);
  return (
    <div className="flex flex-col gap-2">
      {sections.map((section) => (
        <Link
          key={section.id}
          href={section.href}
          className="flex h-11 items-center justify-center rounded-[8px] border border-line bg-bg px-3.5 text-[14px] text-ink no-underline"
        >
          {section.label}
        </Link>
      ))}
    </div>
  );
}
