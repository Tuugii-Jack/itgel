"use client";

import { usePathname, useRouter } from "next/navigation";
import { trimTrailingSlash } from "@/lib/pathname";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  adminApi,
  api,
  ApiError,
  clearRequestCache,
  clearSessionClientState,
  endSession,
  isAuthError,
  readSession,
  watchOtherTabs,
} from "./api";
import { deferEffect } from "./deferEffect";
import { clearCheckoutDraft } from "./checkoutDraft";
import { clearCheckoutIdempotencyKey } from "./checkoutIdempotency";
import { canAccessLeasingPortal, canAccessShopPortal, isAdminRole } from "./admin-role";
import { profileLoginPath, workspaceHome } from "./safeNext";
import { useToast } from "./toast";

export interface WorkspaceUser {
  id: string;
  email: string;
  name: string;
  role: string;
  hasLoginPhone?: boolean;
  loginPhones?: string[];
  destinations?: string[];
}

interface AdminSession {
  user: WorkspaceUser | null;
  loading: boolean;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AdminSession | null>(null);

export function AdminSessionProvider({
  children,
  portal = "shop",
}: {
  children: ReactNode;
  portal?: "shop" | "leasing" | "hub";
}) {
  const [user, setUser] = useState<WorkspaceUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const toast = useToast();
  const pathname = trimTrailingSlash(usePathname());

  const allowed = useCallback(
    (role: string) => {
      if (portal === "hub") return isAdminRole(role);
      if (portal === "leasing") return canAccessLeasingPortal(role);
      return canAccessShopPortal(role);
    },
    [portal],
  );

  const load = useCallback(() => {
    const session = readSession("admin");
    if (!session) {
      endSession("admin");
      setUser(null);
      setLoading(false);
      return;
    }
    const isCurrent = () => session === readSession("admin");
    adminApi
      .me()
      .then((me) => {
        if (isCurrent()) setUser(me);
      })
      .catch((error) => {
        if (!isCurrent()) return;
        if (isAuthError(error)) endSession("admin");
        else if (error instanceof ApiError) toast.error(error.message);
        setUser(null);
      })
      .finally(() => {
        // Энэ хооронд өөр хүн нэвтэрсэн бол шинэ ачаалал нь дуусгана.
        if (isCurrent() || !readSession("admin")) setLoading(false);
      });
  }, [toast]);

  useEffect(() => deferEffect(load), [load]);

  // Өөр tab дээр хүн солигдвол өмнөх хүний дэлгэцийг хааж, шинээр ачаална.
  useEffect(
    () =>
      watchOtherTabs(["admin"], () => {
        clearRequestCache();
        setUser(null);
        setLoading(true);
        load();
      }),
    [load],
  );

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace(profileLoginPath(pathname));
      return;
    }
    if (!allowed(user.role)) {
      router.replace(workspaceHome(user.role));
    }
  }, [user, loading, router, pathname, allowed]);

  const signOut = useCallback(async () => {
    try {
      // /auth/logout хэрэглэгч, админы хоёр cookie-г хамт арилгаж, админы токеныг хүчингүй болгоно.
      await api.logout();
    } catch {
      toast.error("Гарч чадсангүй. Интернэтээ шалгаад дахин оролдоно уу.");
      return;
    }
    clearSessionClientState();
    clearCheckoutDraft();
    clearCheckoutIdempotencyKey();
    setUser(null);
    router.replace("/profile");
  }, [router, toast]);

  const value = useMemo<AdminSession>(
    () => ({ user, loading, signOut }),
    [user, loading, signOut],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdminSession(): AdminSession {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAdminSession нь AdminSessionProvider дотор байх ёстой.");
  return ctx;
}
