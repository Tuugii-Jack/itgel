"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useTransition } from "react";

const settle = (waiting: (() => void)[]) => waiting.splice(0).forEach((resolve) => resolve());

/**
 * Хуудас солигдож дуусахад биелэх Promise өгнө. Товчны handler-аас `return navigate("/checkout")`
 * гэвэл дарсан товч шинэ хуудас нээгдтэл хүлээнэ: үйлдэл дуусаад хуудас нь ачаалж байхад ч хоосон бүдгэрэхгүй.
 */
export function useNavigate(): (href: string, options?: { replace?: boolean }) => Promise<void> {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const arrived = useRef<(() => void)[]>([]);

  useEffect(() => {
    if (!pending) settle(arrived.current);
  }, [pending]);
  // Хуудас солигдоход дарсан товч нь хамт алга болдог.
  useEffect(() => {
    const waiting = arrived.current;
    return () => settle(waiting);
  }, []);

  return useCallback(
    (href, options) =>
      new Promise<void>((resolve) => {
        startTransition(() => {
          arrived.current.push(resolve);
          if (options?.replace) router.replace(href);
          else router.push(href);
        });
      }),
    [router],
  );
}
