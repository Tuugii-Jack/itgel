"use client";

import { Button } from "@/components/ui";
import { useToast } from "@/lib/toast";

/** Хэрэглэгч өөрөө төлөх хуудасны холбоос. */
export function CopyPayLink({ code }: { code: string }) {
  const toast = useToast();
  return (
    <Button
      variant="outline"
      onClick={() => navigator.clipboard.writeText(`${window.location.origin}/t/${encodeURIComponent(code)}`).then(() => toast.success("Төлбөрийн холбоос хууллаа."), () => toast.error("Холбоос хуулж чадсангүй."))}
    >
      Төлбөрийн холбоос хуулах
    </Button>
  );
}
