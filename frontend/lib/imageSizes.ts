/**
 * Зургийг дэлгэцэнд хэрэгтэй хэмжээгээр нь авах. Хадгалсан эх зураг 2400px хүртэл урт: 180px-ийн картад бүтнээр нь татвал
 * утсанд хэдэн арван дахин их өгөгдөл явна. Vercel-ийн зураг багасгагч төлбөртэй тул `NEXT_PUBLIC_IMAGE_HOST` (зургийн
 * сангийн нэр, жишээ нь `pub-….r2.dev`) тавьсан build-д л ажиллана. Тавиагүй бол эх зургаа шууд авна.
 */
const PHONE_WIDTHS = [480, 828, 1200];
const THUMB_WIDTHS = [160, 320];
const QUALITY = 75;
const MONTH_SECONDS = 31 * 24 * 60 * 60;

/** «pub-x.r2.dev», «https://pub-x.r2.dev/» хоёр ижил. Буруу утга бол null: багасгахгүй. */
export function imageHost(value: string | undefined): string | null {
  const text = value?.trim();
  if (!text) return null;
  try {
    const { hostname } = new URL(text.includes("://") ? text : `https://${text}`);
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(hostname) ? hostname : null;
  } catch {
    return null;
  }
}

/** next.config.ts-ийн `images`. Зөвхөн энэ сангийн, `?…`-гүй зураг: өөр хүн манай төлбөрөөр зураг багасгуулахгүй. */
export const imageConfig = (value: string | undefined) => {
  const host = imageHost(value);
  return {
    deviceSizes: PHONE_WIDTHS,
    imageSizes: THUMB_WIDTHS,
    qualities: [QUALITY],
    formats: ["image/webp" as const],
    minimumCacheTTL: MONTH_SECONDS,
    remotePatterns: host ? [{ protocol: "https" as const, hostname: host, port: "", search: "" }] : [],
  };
};

const HOST = imageHost(process.env.NEXT_PUBLIC_IMAGE_HOST);

/** Багасгасан хувилбарууд, эсвэл null: эх зургаар нь. */
export function smallerImages(src: string, host = HOST): { src: string; srcSet: string } | null {
  if (!host || !src.startsWith(`https://${host}/`) || src.includes("?") || src.includes("#")) return null;
  const at = (width: number) => `/_next/image?url=${encodeURIComponent(src)}&w=${width}&q=${QUALITY}`;
  const widths = [...THUMB_WIDTHS, ...PHONE_WIDTHS];
  return { src: at(828), srcSet: widths.map((width) => `${at(width)} ${width}w`).join(", ") };
}
