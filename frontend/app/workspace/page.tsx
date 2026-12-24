"use client";

import { Spinner } from "@/components/ui";
import { StaffFrame } from "@/features/auth/components/StaffFrame";
import { WorkspaceChooser } from "@/features/auth/components/WorkspaceChooser";
import { isOwner } from "@/lib/admin-role";
import { AdminSessionProvider, useAdminSession } from "@/lib/admin-session";
import { workspaceHome } from "@/lib/safeNext";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function WorkspacePage() {
  return (
    <AdminSessionProvider portal="hub">
      <Hub />
    </AdminSessionProvider>
  );
}

function Hub() {
  const { user, loading } = useAdminSession();
  const router = useRouter();

  useEffect(() => {
    if (loading || !user) return;
    if (isOwner(user.role)) return;
    router.replace(workspaceHome(user.role));
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner className="text-muted" />
      </div>
    );
  }

  if (!isOwner(user.role)) {
    return (
      <div className="flex min-h-dvh items-center justify-center">
        <Spinner className="text-muted" />
      </div>
    );
  }

  return (
    <StaffFrame>
      <h1 className="m-0 mb-[18px] text-[28px] leading-tight font-extrabold tracking-[-0.03em] text-secondary">Хаашаа орох вэ</h1>
      <WorkspaceChooser role={user.role} destinations={user.destinations} />
    </StaffFrame>
  );
}
