import type { MetadataRoute } from "next";

/** Хуучин WooCommerce дэлгүүрийн хаягууд — одоо байхгүй ч ботууд дуудсаар байна. */
const OLD_STORE = ["/shop", "/product-category", "/product/", "/my-account", "/wp-"];

/** Хувийн болон хайлтад хэрэггүй хуудас. Барааны хуудас `/p/` нээлттэй. */
const PRIVATE = ["/workspace", "/checkout", "/cart", "/profile", "/success", "/t"];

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

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", disallow: [...OLD_STORE, ...PRIVATE] },
      { userAgent: AI_TRAINING, disallow: "/" },
    ],
  };
}
