"use client";

import Link from "next/link";
import { Button, ErrorNote } from "@/components/ui";

export function ProductUnavailable({ message }: { message: string }) {
  return (
    <div className='p-4'>
      <ErrorNote>{message}</ErrorNote>
      <Link href='/' className='no-underline'>
        <Button className='mt-4' variant='outline'>
          Нүүр хуудас
        </Button>
      </Link>
    </div>
  );
}
