"use client";

import Link from "next/link";
import { ErrorNote, buttonClass, LinkPending } from "@/components/ui";

export function ProductUnavailable({ message }: { message: string }) {
  return (
    <div className='p-4'>
      <ErrorNote>{message}</ErrorNote>
      <Link href='/' className={`${buttonClass({ variant: "outline" })} mt-4`}>
        Нүүр хуудас
        <LinkPending />
      </Link>
    </div>
  );
}
