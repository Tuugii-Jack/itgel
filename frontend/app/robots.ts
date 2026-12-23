import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/seo";

/** Хуучин WooCommerce дэлгүүрийн хаягууд — одоо байхгүй ч ботууд дуудсаар байна. */
const OLD_STORE = ["/shop", "/product-category", "/product/", "/my-account", "/wp-"];

/** AI сургалтын өгөгдөл цуглуулагчид. Хайлт болон холбоосын preview ботыг энд бүү нэм. */
const AI_TRAINING = [
  "AI2Bot",
  "Amazonbot",
  "anthropic-ai",
  "Applebot-Extended",
  "Bytespider",
  "CCBot",
  "ClaudeBot",
  "cohere-training-data-crawler",
  "Diffbot",
  "FacebookBot",
  "Google-Extended",
  "GPTBot",
  "ImagesiftBot",
  "Meta-ExternalAgent",
  "omgili",
  "PanguBot",
  "Timpibot",
  "Webzio-Extended",
];

/** Хувийн хуудсыг энд хориглохгүй: Google нээж уншаагүй бол noindex-ийг мэдэхгүй (next.config.ts). */
export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", disallow: OLD_STORE },
      { userAgent: AI_TRAINING, disallow: "/" },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
  };
}
