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
import { usePathname } from "next/navigation";
import {
  adminApi,
  api,
  ApiError,
  clearRequestCache,
  clearSessionClientState,
  endSession,
  isAuthError,
  readSession,
  startSession,
  watchOtherTabs,
} from "./api";
import { arrivedTicket, setArrivedCount, useArrivedCount } from "./arrivedCount";
import { clearCheckoutDraft } from "./checkoutDraft";
import { clearCheckoutIdempotencyKey } from "./checkoutIdempotency";
import { useToast } from "./toast";
import type { Me } from "@/types";
import type { WorkspaceUser } from "./admin-session";

interface Session {
  me: Me | null;
  workspace: WorkspaceUser | null;
  loading: boolean;
  /** Нэвтэрсэн ч хэн болохыг нь сервер хэлж чадаагүй. Гарсан гэсэн үг биш: нэвтрэх маягт харуулж болохгүй. */
  failed: boolean;
  /** Сервер cookie-г тавьсны дараа дуудна. workspace өгөхгүй бол админы сесс хэвээр. */
  signIn: (workspace?: { user: WorkspaceUser } | null) => Promise<void>;
  signOut: () => Promise<void>;
  /** Бүх төхөөрөмж дээрх сессийг хаана. */
  signOutEverywhere: () => Promise<void>;
  refresh: () => Promise<void>;
}

const Ctx = createContext<Session | null>(null);

/** Нэрээ бичээгүй хүн нэвтрэлтээ дуусгаагүй: хуудсыг дахин нээхэд нэр асуух алхмаасаа үргэлжилнэ. */
export const isNamed = (me: Me | null): me is Me => Boolean(me?.name?.trim());

/** /me унасны дараа өөрөө дахин оролдох хугацаа, мс. Саад удаан үргэлжилбэл сервер рүү цувуулахгүй. */
const RETRY_MS = [4_000, 8_000, 15_000, 30_000];
/** Хуудас руу буцаж ороход энэ хугацаанаас ойрхон дахин асуухгүй. */
const STALE_MS = 60_000;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceUser | null>(null);
  const [loading, setLoading] = useState(true);
  /** Дараалан унасан тоо. 0 — саадгүй. */
  const [failures, setFailures] = useState(0);
  /** Өөр tab дээр хүн солигдоход нэмэгдэж, доторх бүх төлвийг шинээр эхлүүлнэ. */
  const [identity, setIdentity] = useState(0);
  const refreshVersion = useRef(0);
  /** Хамгийн сүүлд `/me` асуусан цаг. */
  const askedAt = useRef(0);
  const toast = useToast();

  const refresh = useCallback(async () => {
    const version = ++refreshVersion.current, ticket = arrivedTicket();
    askedAt.current = Date.now();
    const session = readSession("customer");
    const isCurrent = () =>
      version === refreshVersion.current && session === readSession("customer");
    try {
      // Зочин /me дуудахгүй.
      const next = await (session ? api.me() : null);
      if (!isCurrent()) return;
      setMe(next);
      if (next) setArrivedCount(ticket, next.id, next.arrivedCount ?? 0);
      setFailures(0);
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
      // Зөвхөн 401 нь «гарсан» гэсэн үг. Сүлжээ, 5xx, галт хананы 403 үед танигдсан хүн, дэлгэц нь хэвээр үлдэнэ.
      if (!(error instanceof ApiError) || error.status !== 401) return setFailures((count) => count + 1);
      endSession("customer");
      setFailures(0);
      setMe(null);
      setWorkspace(null);
    } finally {
      if (version === refreshVersion.current) setLoading(false);
    }
  }, []);

  const failed = failures > 0 && !me;
  // Дэлгэц дээр хуучин мэдээлэл байсан ч ард нь дахин асууна.
  useEffect(() => {
    if (failures === 0) return;
    const again = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    const timer = setTimeout(again, RETRY_MS[Math.min(failures, RETRY_MS.length) - 1]);
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [failures, refresh]);

  // Таб руу буцаж ороход шинэчилнэ: бараа ирсэн, авсан байж болно. Минутад нэгээс олонгүй. Зочинд хүсэлт явахгүй. Саадтай үед дээрх нь асууна.
  const watching = me !== null && failures === 0;
  const refreshStale = useCallback(() => {
    if (document.visibilityState === "visible" && Date.now() - askedAt.current >= STALE_MS) void refresh();
  }, [refresh]);
  useEffect(() => {
    if (!watching) return;
    document.addEventListener("visibilitychange", refreshStale);
    window.addEventListener("pageshow", refreshStale);
    return () => {
      document.removeEventListener("visibilitychange", refreshStale);
      window.removeEventListener("pageshow", refreshStale);
    };
  }, [watching, refreshStale]);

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
        setFailures(0);
        setLoading(true);
        setIdentity((n) => n + 1);
        void refresh();
      }),
    [refresh],
  );

  const signIn = useCallback(
    async (grant?: { user: WorkspaceUser } | null) => {
      startSession("customer");
      if (grant) {
        startSession("admin");
        setWorkspace(grant.user);
      }
      clearCheckoutDraft();
      clearCheckoutIdempotencyKey();
      clearRequestCache();
      setMe(null);
      setFailures(0);
      setLoading(true);
      await refresh();
    },
    [refresh],
  );

  const leave = useCallback(async (logout: () => Promise<unknown>) => {
    try {
      // Cookie-г зөвхөн сервер арилгана. Амжилтгүй бол гарсан мэт харагдуулахгүй.
      await logout();
    } catch {
      toast.error("Гарч чадсангүй. Интернэтээ шалгаад дахин оролдоно уу.");
      return;
    }
    refreshVersion.current += 1;
    clearSessionClientState("customer");
    clearCheckoutDraft();
    clearCheckoutIdempotencyKey();
    setMe(null);
    setFailures(0);
    setLoading(false);
  }, [toast]);

  const signOut = useCallback(() => leave(api.logout), [leave]);
  const signOutEverywhere = useCallback(() => leave(api.logoutAll), [leave]);

  const value = useMemo<Session>(
    () => ({ me, workspace, loading, failed, signIn, signOut, signOutEverywhere, refresh }),
    [me, workspace, loading, failed, signIn, signOut, signOutEverywhere, refresh],
  );

  return (
    <Ctx.Provider value={value}>
      <TakenGoods onMove={refreshStale} />
      <Fragment key={identity}>{children}</Fragment>
    </Ctx.Provider>
  );
}

/** Ирсэн бараатай хүн хуудас солиход тоог шинэчилнэ: бараагаа дэлгүүрт аваад табаа хаагаагүй байж болно. Бусад хүнд нэмэлт хүсэлт явахгүй. */
function TakenGoods({ onMove }: { onMove: () => void }) {
  const path = usePathname(), waiting = useArrivedCount() > 0;
  const seen = useRef(path);
  useEffect(() => {
    if (seen.current === path) return;
    seen.current = path;
    if (waiting) onMove();
  }, [path, waiting, onMove]);
  return null;
}

export function useSession(): Session {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useSession нь SessionProvider дотор байх ёстой.");
  return ctx;
}
