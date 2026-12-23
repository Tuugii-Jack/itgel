import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import type { AuthMethods } from "./api";

/** Аль аргаар нэвтрэхийг сервер шийднэ. `undefined` — асууж байна, `null` — хариу өгсөнгүй. */
export function useAuthMethods(): AuthMethods | null | undefined {
  const [methods, setMethods] = useState<AuthMethods | null>();
  useEffect(() => {
    let alive = true;
    api.authMethods().then((value) => alive && setMethods(value), () => alive && setMethods(null));
    return () => {
      alive = false;
    };
  }, []);
  return methods;
}
