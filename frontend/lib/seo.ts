import type { Metadata } from "next";

export const SITE_URL = "https://itgelshop.mn";
export const SITE_TITLE = "itgel — захиалгын дэлгүүр";
export const SITE_DESCRIPTION =
  "Гадаадаас захиалгаар бараа авчирдаг дэлгүүр. Одоо захиалж, ирэхэд мэдэгдэнэ.";

/** Хайлт, Facebook-ийн холбоосын мэдээлэл. Next `openGraph`-ийг нэгтгэдэггүй, бүтнээр нь сольдог. */
export function pageMetadata({
  path,
  title = SITE_TITLE,
  description = SITE_DESCRIPTION,
  image,
}: {
  path: string;
  title?: string;
  description?: string;
  image?: string;
}): Metadata {
  return {
    title,
    description,
    alternates: { canonical: path },
    openGraph: {
      type: "website",
      siteName: "itgel",
      locale: "mn_MN",
      url: path,
      title,
      description,
      images: [image ?? "/logo.png"],
    },
    twitter: { card: image ? "summary_large_image" : "summary" },
  };
}
