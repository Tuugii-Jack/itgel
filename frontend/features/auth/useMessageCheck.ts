import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";
import { send } from "@/lib/api/http";
import { VERIFY_ORIGIN } from "@/lib/verifyOrigin";
import type { Finish } from "./api";
import type { Attempt } from "./attempt";

const EVERY_MS = 3_000;
const POLL_TIMEOUT_MS = 5_000;

/** Хариу өгөхгүй бол `null`: дараагийн удаа дахин асууна. */
async function messageStatus(sessionId: string): Promise<"PENDING" | "VERIFIED" | "EXPIRED" | null> {
  try {
    const { ok, status, text } = await send(`${VERIFY_ORIGIN}/sessions/${encodeURIComponent(sessionId)}`, { cache: "no-store" }, { timeoutMs: POLL_TIMEOUT_MS, purpose: "write" });
    if (status === 404) return "EXPIRED";
    return ok ? ((JSON.parse(text) as { sessionStatus?: "PENDING" | "VERIFIED" | "EXPIRED" }).sessionStatus ?? null) : null;
  } catch {
    return null;
  }
}

/**
 * Мессеж ирсэн эсэхийг 3 секунд тутам verify.mn-ээс асууж, ирмэгц манай сервероор дуусгана. Хуудас далд байхад зогсож,
 * буцаж ирмэгц шууд шалгана. Хөтөч verify.mn-д хүрэхгүй байсан ч «Шалгах» товч манай сервероос шууд асууна.
 */
export function useMessageCheck<T>({ attempt, finish, onVerified, onExpired, onLost }: {
  attempt: Attempt;
  finish: (id: string) => Promise<Finish<T>>;
  onVerified: (result: T) => Promise<void> | void;
  onExpired: () => void;
  /** Энэ оролдлого дуусгах боломжгүй: дахин эхлүүлнэ. */
  onLost: (message: string) => void;
}) {
  const [phase, setPhase] = useState<"waiting" | "verified">("waiting");
  const [note, setNote] = useState<string | null>(null);
  const running = useRef<Promise<void> | null>(null);
  const over = useRef(false);
  const latest = useRef({ finish, onVerified, onExpired, onLost });
  useEffect(() => {
    latest.current = { finish, onVerified, onExpired, onLost };
  });

  const conclude = useCallback((source: "auto" | "user" = "auto"): Promise<void> => {
    if (over.current) return Promise.resolve();
    running.current ??= (async () => {
      setNote(null);
      try {
        const result = await latest.current.finish(attempt.id);
        if (over.current) return;
        if (result.status === "VERIFIED") {
          over.current = true;
          setPhase("verified");
          await latest.current.onVerified(result);
        } else if (result.status === "EXPIRED" || Date.parse(attempt.expiresAt) <= Date.now()) {
          over.current = true;
          latest.current.onExpired();
        } else if (source === "user") setNote("Мессеж хараахан ирээгүй байна. Илгээсэн бол түр хүлээнэ үү.");
      } catch (error) {
        const known = error instanceof ApiError ? error : null;
        // 400, 404, 409: оролдлого энэ хөтчийнх биш, ашиглагдсан, эсвэл арга нь солигдсон. Бусад нь түр зуурын.
        if (known && [400, 404, 409].includes(known.status)) {
          over.current = true;
          latest.current.onLost(known.message);
        } else if (source === "user") setNote(known?.message ?? "Шалгаж чадсангүй. Дахин оролдоно уу.");
      } finally {
        running.current = null;
      }
    })();
    return running.current;
  }, [attempt]);

  useEffect(() => {
    over.current = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let asking = false;
    const visible = () => document.visibilityState === "visible";
    const plan = () => {
      clearTimeout(timer);
      if (!over.current && visible()) timer = setTimeout(look, EVERY_MS);
    };
    const look = async () => {
      if (asking || over.current || !visible()) return;
      asking = true;
      clearTimeout(timer);
      try {
        // Хугацаа дууссан ч мессеж нь амжиж ирсэн байж болно: эцсийн үгийг сервер хэлнэ.
        const late = Date.parse(attempt.expiresAt) <= Date.now();
        if (late || ["VERIFIED", "EXPIRED"].includes((await messageStatus(attempt.sessionId)) ?? "")) await conclude();
      } finally {
        asking = false;
        plan();
      }
    };
    const onReturn = () => {
      if (visible()) void look();
      else clearTimeout(timer);
    };
    void look();
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("pageshow", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      over.current = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("pageshow", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [attempt, conclude]);

  return { phase, note, check: () => conclude("user") };
}
