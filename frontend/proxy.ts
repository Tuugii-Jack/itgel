import { NextResponse, type NextRequest } from "next/server";
import { trimTrailingSlash } from "./lib/pathname";
import { profileLoginPath, staffLoginPath } from "./lib/safeNext";

const ADMIN_SESSION_COOKIE = "itgel_admin_session";

const SHOP_HOST = (
  process.env.NEXT_PUBLIC_SHOP_HOST || "itgelshop.mn"
).toLowerCase();
const ADMIN_HOST = (
  process.env.NEXT_PUBLIC_ADMIN_HOST || "admin.itgelshop.mn"
).toLowerCase();

function requestHost(request: NextRequest): string {
  const forwarded = request.headers.get("x-forwarded-host");
  const raw = forwarded ?? request.headers.get("host") ?? request.nextUrl.hostname;
  return raw.split(",")[0].trim().split(":")[0].toLowerCase();
}

function isAdminHost(host: string): boolean {
  return host === ADMIN_HOST;
}

function shopOrigin(): string {
  return `https://${SHOP_HOST}`;
}

function redirectOnHost(origin: string, pathname: string, search: string) {
  return NextResponse.redirect(new URL(`${origin}${pathname}${search}`), 308);
}

function hasWorkspaceSession(request: NextRequest): boolean {
  return request.cookies.get(ADMIN_SESSION_COOKIE)?.value === "1";
}

// NEXT_PUBLIC_ утга build үед кодод бичигддэг. CATALOG_API_URL-ийг зөвхөн тест ажиллах үед өгнө.
const API_URL = process.env.CATALOG_API_URL ?? process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";
const MODE_KEEP_MS = 60_000;
let mode: { at: number; staffPage: boolean } | null = null;

/**
 * Ажилтан тусдаа хуудсаар нэвтрэх үү (сервер мессежээр нэвтрэх горимтой). Нэвтрээгүй хүн /workspace нээхэд л асууж,
 * минут санана. Сервер хариу өгөхгүй бол одоогийнхоор `/profile`.
 */
async function hasStaffPage(): Promise<boolean> {
  if (mode && Date.now() - mode.at < MODE_KEEP_MS) return mode.staffPage;
  try {
    const res = await fetch(`${API_URL}/auth/methods`, { signal: AbortSignal.timeout(1_500) });
    const { data } = (await res.json()) as { data?: { customer?: string } };
    mode = { at: Date.now(), staffPage: res.ok && data?.customer === "verify" };
    return mode.staffPage;
  } catch {
    return false;
  }
}

function isRetiredStaffPath(pathname: string): boolean {
  return (
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/leasing" ||
    pathname.startsWith("/leasing/")
  );
}

/**
 * Дэлгүүр: itgelshop.mn
 * Удирдлага: /workspace. Хуучин /admin, /leasing — 404, шинэ замыг илчлэхгүй.
 */
export async function proxy(request: NextRequest) {
  const host = requestHost(request);
  const { search } = request.nextUrl;
  const pathname = trimTrailingSlash(request.nextUrl.pathname);

  if (isRetiredStaffPath(pathname)) {
    return NextResponse.next();
  }

  if (isAdminHost(host)) {
    if (pathname === "/") {
      const url = request.nextUrl.clone();
      url.pathname = "/workspace";
      url.search = "";
      return NextResponse.redirect(url);
    }
    if (!pathname.startsWith("/workspace")) {
      return redirectOnHost(shopOrigin(), pathname, search);
    }
  }

  if (pathname.startsWith("/workspace") && pathname !== "/workspace/login" && !hasWorkspaceSession(request)) {
    if (await hasStaffPage()) return NextResponse.redirect(new URL(staffLoginPath(`${pathname}${search}`), request.nextUrl));
    const dest = profileLoginPath(`${pathname}${search}`);
    if (isAdminHost(host)) {
      return NextResponse.redirect(new URL(`${shopOrigin()}${dest}`));
    }
    return NextResponse.redirect(new URL(dest, request.nextUrl));
  }

  return NextResponse.next();
}

/**
 * Дэлгүүрийн энгийн хуудсанд proxy ажиллахгүй — хүсэлт бүр function дуудахгүй.
 * matcher-ийг build үед статикаар уншдаг тул host-ийг шууд бичнэ: NEXT_PUBLIC_ADMIN_HOST-ийг
 * өөрчилбөл энд мөн өөрчил.
 */
export const config = {
  matcher: [
    "/workspace/:path*",
    {
      source:
        "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
      has: [{ type: "host", value: "admin.itgelshop.mn" }],
    },
  ],
};
