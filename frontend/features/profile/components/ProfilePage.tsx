"use client";

import { useRouter } from "next/navigation";
import { Suspense, useEffect } from "react";
import { BackBar } from "@/components/layout/BackBar";
import { SignIn } from "@/features/auth/components/SignIn";
import { useAuthMethods } from "@/features/auth/useAuthMethods";
import { safeNextPath, staffLoginPath, workspaceHome } from "@/lib/safeNext";
import { useSession } from "@/lib/session";
import { Profile } from "./Profile";
import { ProfileSkeleton } from "./ProfileSkeleton";

export function ProfilePage() {
  const { me, loading } = useSession();
  if (loading) return <ProfileSkeleton />;
  if (!me) return <Guest />;
  return <Suspense fallback={<ProfileSkeleton />}><Profile key={me.id} me={me} /></Suspense>;
}

function Guest() {
  const router = useRouter();
  const staffMovedAway = useAuthMethods()?.customer === "verify";
  const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
  // Мессежээр нэвтрэх горимд ажилтан тусдаа хуудсаар нэвтэрнэ: хуучин холбоостой хүнийг тийш нь оруулна.
  const staff = staffMovedAway && next?.startsWith("/workspace") ? staffLoginPath(next) : null;
  useEffect(() => {
    if (staff) router.replace(staff);
  }, [staff, router]);
  if (staff) return <ProfileSkeleton />;
  return (
    <>
      <BackBar title="Нэвтрэх" href="/" />
      <div className="mx-auto w-full max-w-[1200px] px-4 pt-3 pb-10 lg:px-6 lg:pt-14 lg:pb-20">
        <SignIn
          onDone={(workspace) => {
            if (next) router.replace(next);
            else if (workspace?.user.role) router.replace(workspaceHome(workspace.user.role));
          }}
        />
      </div>
    </>
  );
}
