"use client";

import {
  Fragment,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  adminApi,
  api,
  clearRequestCache,
  clearSessionClientState,
  endSession,
  isAuthError,
  readSession,
  startSession,
  watchOtherTabs,
} from "./api";
import { clearCheckoutDraft } from "./checkoutDraft";
import { clearCheckoutIdempotencyKey } from "./checkoutIdempotency";
import { useToast } from "./toast";
import type { Me } from "./types";
import type { WorkspaceUser } from "./admin-session";

interface Session {
  me: Me | null;
  workspace: WorkspaceUser | null;
  loading: boolean;
  /** Сервер cookie-г тавьсны дараа дуудна. workspace өгөхгүй бол админы сесс хэвээр. */
  signIn: (workspace?: { user: WorkspaceUser } | null) => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceUser | null>(null);
  const [loading, setLoading] = useState(true);
  /** Өөр tab дээр хүн солигдоход нэмэгдэж, доторх бүх төлвийг шинээр эхлүүлнэ. */
  const [identity, setIdentity] = useState(0);
  const refreshVersion = useRef(0);
  const toast = useToast();

  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current;
    const session = readSession("customer");
    const isCurrent = () =>
      version === refreshVersion.current && session === readSession("customer");
    try {
      // Зочин /me дуудахгүй.
      const next = await (session ? api.me() : null);
      if (!isCurrent()) return;
      setMe(next);
      if (readSession("admin")) {
        try {
          const admin = await adminApi.me();
          if (isCurrent()) setWorkspace(admin);
        } catch (error) {
          if (!isCurrent()) return;
          if (isAuthError(error)) endSession("admin");
          setWorkspace(null);
        }
      } else {
        setWorkspace(null);
      }
    } catch (error) {
      if (!isCurrent()) return;
      if (isAuthError(error)) endSession("customer");
      setMe(null);
      setWorkspace(null);
    } finally {
      if (version === refreshVersion.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (active) void refresh();
    });
    return () => {
      active = false;
      refreshVersion.current += 1;
    };
  }, [refresh]);

  useEffect(
    () =>
      watchOtherTabs(["customer", "admin"], () => {
        clearRequestCache();
        setMe(null);
        setWorkspace(null);
        setLoading(true);
        setIdentity((n) => n + 1);
        void refresh();
      }),
    [refresh],
  );

  const signIn = useCallback(
    async (grant?: { user: WorkspaceUser } | null) => {
      startSession("customer");
      if (grant) startSession("admin");
      else if (grant === null) endSession("admin");
      if (grant !== undefined) setWorkspace(grant?.user ?? null);
      clearCheckoutDraft();
      clearCheckoutIdempotencyKey();
      clearRequestCache();
      setMe(null);
      setLoading(true);
      await refresh();
    },
    [refresh],
  );

  const signOut = useCallback(async () => {
    try {
      // Cookie-г зөвхөн сервер арилгана. Амжилтгүй бол гарсан мэт харагдуулахгүй.
      await api.logout();
    } catch {
      toast.error("Гарч чадсангүй. Интернэтээ шалгаад дахин оролдоно уу.");
      return;
    }
    refreshVersion.current += 1;
    clearSessionClientState();
    clearCheckoutDraft();
    clearCheckoutIdempotencyKey();
    setMe(null);
    setWorkspace(null);
    setLoading(false);
  }, [toast]);

  const value = useMemo<Session>(
    () => ({ me, workspace, loading, signIn, signOut, refresh }),
    [me, workspace, loading, signIn, signOut, refresh],
  );

  return (
    <Ctx.Provider value={value}>
      <Fragment key={identity}>{children}</Fragment>
    </Ctx.Provider>
  );
}

export function useSession(): Session {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSession нь SessionProvider дотор байх ёстой.");
  return ctx;
}
