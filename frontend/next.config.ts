import type { NextConfig } from "next";
import { imageConfig } from "./lib/imageSizes";
import { securityHeaders } from "./lib/securityHeaders";

const apiRewrite = process.env.API_REWRITE?.replace(/\/$/, "");

// lib/api/client.ts-ийн API_BASE-тай ижил утга — CSP connect-src зөвхөн түүнийг зөвшөөрнө.
const apiUrl = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: imageConfig(process.env.NEXT_PUBLIC_IMAGE_HOST),
  async headers() {
    return [
      {
        source: "/:path*",
        headers: securityHeaders({ apiUrl, dev: process.env.NODE_ENV === "development" }),
      },
      {
        // Сагс, төлбөр, профайл, захиалга хянах, амжилттай хуудас, удирдлага — хайлтад гарахгүй.
        source: "/:page(cart|profile|success|t|workspace)/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      },
    ];
  },
  // Каталогийн хуудас 60 секунд тутам шинэчлэгдэнэ. Удаан хүн ороогүй бол 5 минутаас хуучин үнэ,
  // үлдэгдэл харуулахгүй: дараагийн хүн шинэ хуудсыг хүлээж авна.
  expireTime: 300,
  // Lockfile хайж дээш явахгүй, энэ хавтсыг төслийн үндэс гэж үзнэ.
  turbopack: { root: __dirname },
  // /shop/ мэт хуучин хаяг 308-гүйгээр шууд 404 өгнө — ботын хүсэлт хоёр дахин болохгүй.
  // Тиймээс usePathname() төгсгөлийн `/`-тэй байж болно: lib/pathname.ts.
  skipTrailingSlashRedirect: true,
  allowedDevOrigins: ["127.0.0.1", "*.trycloudflare.com", "*.loca.lt"],
  // «Ачааны багц» нь «Ачаа» болсон: хадгалсан холбоостой ажилтан шинэ хуудсанд очно.
  // Төлбөрийн хэлбэр сагсан дотор орсон. Хуучин хуудас нээлттэй байсан, хадгалсан холбоостой хүн сагс руугаа очно.
  async redirects() {
    return [
      { source: "/checkout", destination: "/cart", permanent: false },
      { source: "/workspace/shop/batches/:path*", destination: "/workspace/shop/cargo", permanent: false },
    ];
  },
  async rewrites() {
    if (!apiRewrite) return [];
    return [{ source: "/api/:path*", destination: `${apiRewrite}/api/:path*` }];
  },
};

export default nextConfig;
