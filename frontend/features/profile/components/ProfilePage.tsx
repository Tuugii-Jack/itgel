"use client";

import { useRouter } from "next/navigation";
import { Suspense, useEffect } from "react";
import { SignInPage } from "@/features/auth/components/SignIn";
import { useAuthMethods } from "@/features/auth/useAuthMethods";
import { safeNextPath, staffLoginPath, workspaceHome } from "@/lib/safeNext";
import { isNamed, useSession } from "@/lib/session";
import { Profile } from "./Profile";
import { ProfileSkeleton } from "./ProfileSkeleton";

export function ProfilePage() {
  const { me, loading } = useSession();
  if (loading) return <ProfileSkeleton />;
  if (!isNamed(me)) return <Guest />;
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
    <SignInPage
      back="/"
      onDone={(workspace) => {
        if (next) router.replace(next);
        else if (workspace?.user.role) router.replace(workspaceHome(workspace.user.role));
      }}
    />
  );
}
