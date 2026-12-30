import { ApiError, request } from "@/lib/api/client";
import type { Attempt } from "./attempt";

export type AuthMethods = {
  /** code — кодоор. verify — хэрэглэгч өөрөө мессеж илгээнэ. */
  customer: "code" | "verify";
  /** verify үед кодоор нэвтрэх нөөц зам нээлттэй. */
  codeFallback: boolean;
  /** Мессеж илгээхэд оператор хэрэглэгчээс авах төлбөр, ₮. */
  operatorFee: number;
};
export type WorkspaceGrant = { user: { id: string; email: string; name: string; role: string; destinations?: string[] } };
type SignedInCustomer = { id: string; phone: string | null; name: string | null; email: string | null };
export type CodeSent = { phone: string; expiresInSec: number; resendAfterSec: number; smsStatus?: string };
export type Finish<T> = { status: "PENDING" | "EXPIRED" } | ({ status: "VERIFIED" } & T);

const post = <T>(path: string, body: unknown) => request<T>(path, { method: "POST", body }).then((r) => r.data);

export const shopAuthApi = {
  /** Хуучин сервер энэ хаягийг мэдэхгүй: тэр үед зөвхөн код байсан. */
  authMethods: () =>
    request<AuthMethods>("/auth/methods").then((r) => r.data, (error: unknown): AuthMethods => {
      if (error instanceof ApiError && error.status === 404) return { customer: "code", codeFallback: false, operatorFee: 0 };
      throw error;
    }),

  sendOtp: (phone: string) => post<CodeSent>("/auth/otp", { phone }),
  verifyOtp: (phone: string, code: string) => post<{ customer: SignedInCustomer; workspace: WorkspaceGrant | null }>("/auth/verify", { phone, code }),

  startPhoneLogin: (phone: string) => post<Attempt>("/auth/phone/start", { phone }),
  finishPhoneLogin: (id: string) => post<Finish<{ customer: SignedInCustomer }>>("/auth/phone/finish", { id }),
  startPhoneMove: (phone: string) => post<Attempt>("/me/phone/start", { phone }),
  finishPhoneMove: (id: string) => post<Finish<{ customer: SignedInCustomer }>>("/me/phone/finish", { id }),

  sendStaffOtp: (phone: string) => post<CodeSent>("/auth/staff/otp", { phone }),
  verifyStaffOtp: (phone: string, code: string) => post<{ workspace: WorkspaceGrant }>("/auth/staff/verify", { phone, code }),

  logoutAll: () => request<{ ok: boolean }>("/me/logout-all", { method: "POST", auth: "customer" }).then((r) => r.data),
  /** Зөвхөн хэрэглэгч гарна: энэ хөтчид нэвтэрсэн ажилтан үлдэнэ. */
  logout: () => request<{ ok: boolean }>("/auth/logout", { method: "POST", auth: "customer", body: { scope: "customer" } }).then((r) => r.data),
};
