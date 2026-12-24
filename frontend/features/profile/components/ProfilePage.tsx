"use client";

import { useRouter } from "next/navigation";
import { Suspense } from "react";
import { PhoneAuthForm } from "@/features/auth/components/PhoneAuthForm";
import { safeNextPath, workspaceHome } from "@/lib/safeNext";
import { useSession } from "@/lib/session";
import { Profile } from "./Profile";
import { ProfileSkeleton } from "./ProfileSkeleton";

export function ProfilePage() {
  const { me, loading } = useSession();
  if (loading) return <ProfileSkeleton />;
  if (!me) return <SignIn />;
  return <Suspense fallback={<ProfileSkeleton />}><Profile key={me.id} me={me} /></Suspense>;
}

function SignIn() {
  const router = useRouter();
  return (
    <div className="mx-auto w-full max-w-[460px] px-4 pt-[22px] pb-10 lg:pt-14 lg:pb-20">
      <h1 className="m-0 text-[32px] leading-[1.1] font-extrabold tracking-[-0.03em] text-secondary">Нэвтрэх</h1>
      <p className="mt-2 mb-6 text-[17px] leading-[1.5] text-ink-2">Захиалгаа харах, авах аргаа сонгоход хэрэгтэй.</p>
      <PhoneAuthForm
        onDone={(workspace) => {
          const next = safeNextPath(new URLSearchParams(window.location.search).get("next"));
          if (next) router.replace(next);
          else if (workspace?.user.role) router.replace(workspaceHome(workspace.user.role));
        }}
      />
    </div>
  );
}
