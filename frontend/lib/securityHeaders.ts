import { VERIFY_ORIGIN } from "./verifyOrigin";

/**
 * Бүх хуудсанд явах аюулгүй байдлын header. next.config.ts build үед нэг удаа уншина.
 *
 * Nonce ашиглахгүй: nonce нь хуудас бүрийг хүсэлт тутамд server дээр зурахыг шаарддаг тул
 * function, хүсэлтийн хэрэглээг өсгөнө. Next статик хуудсандаа inline script (RSC өгөгдөл)
 * бичдэг учраас script-src-д 'unsafe-inline' үлдэнэ.
 */
const IMAGE_SOURCES = [
  // Барааны зураг, баннер: Cloudflare R2-ийн нийтийн хаяг (backend R2_PUBLIC_BASE_URL).
  "https://*.r2.dev",
  // Backend STORAGE_PROVIDER=supabase үед.
  "https://*.supabase.co",
  // Баннерын зураг байршиж дуустал backend-ийн тавьдаг түр зураг.
  "https://placehold.co",
  // QPay-ийн банкны лого.
  "https://qpay.mn",
  "https://*.qpay.mn",
];

export function contentSecurityPolicy({ apiUrl, dev = false }: { apiUrl: string; dev?: boolean }): string {
  const api = new URL(apiUrl).origin;
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", "'unsafe-inline'", ...(dev ? ["'unsafe-eval'"] : [])],
    "style-src": ["'self'", "'unsafe-inline'"],
    // data: — QPay-ийн QR; blob: — байршуулахын өмнө зургийг хөрвүүлэх.
    "img-src": ["'self'", "data:", "blob:", ...IMAGE_SOURCES],
    "font-src": ["'self'"],
    // Зураг API-аар дамжиж хадгалагддаг тул хөтчөөс storage руу шууд холбогдохгүй.
    // Мессежээр нэвтрэхэд хөтөч зөвхөн төлөвийг эндээс асууна. Нэвтрүүлэхийг манай сервер шийднэ.
    "connect-src": ["'self'", api, VERIFY_ORIGIN, ...(dev ? ["ws:"] : [])],
    // Google Maps; blob: — popup хаагдсан үед баримтыг iframe-ээр хэвлэнэ.
    "frame-src": ["https://www.google.com", "blob:"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, values]) => `${name} ${values.join(" ")}`)
    .join("; ");
}

export function securityHeaders(options: { apiUrl: string; dev?: boolean }): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(options) },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    // Камерыг бараа олгох QR уншигч ашигладаг — зөвхөн манай хуудсанд.
    { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
    { key: "X-Frame-Options", value: "DENY" },
  ];
}
