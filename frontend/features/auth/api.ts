import { request } from "@/lib/api/client";

export const shopAuthApi = {
  sendOtp: (phone: string) =>
    request<{
      phone: string;
      expiresInSec: number;
      resendAfterSec: number;
      smsStatus?: string;
    }>("/auth/otp", {
      method: "POST",
      body: { phone },
    }).then((r) => r.data),

  verifyOtp: (phone: string, code: string) =>
    request<{
      token: string;
      customer: {
        id: string;
        phone: string | null;
        name: string | null;
        email: string | null;
      };
      workspace: {
        token: string;
        user: { id: string; email: string; name: string; role: string; destinations?: string[] };
      } | null;
    }>("/auth/verify", {
      method: "POST",
      body: { phone, code },
    }).then((r) => r.data),

  logout: () =>
    request<{ ok: boolean }>("/auth/logout", { method: "POST", auth: "customer" }).then(
      (r) => r.data,
    ),
};
