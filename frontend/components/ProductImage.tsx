"use client";

import { useState } from "react";
import { ImagePlaceholder } from "@/components/ui";

/**
 * Барааны зураг. Зураггүй эсвэл ачаалагдаагүй үед эвдэрсэн зургийн дүрс
 * харуулахын оронд шугаман placeholder харуулна.
 */
export function ProductImage({
  src,
  alt,
  className = "",
  eager = false,
}: {
  src?: string | null;
  alt: string;
  className?: string;
  /** Хуудас нээхэд шууд харагдах гол зураг — дэлгэц рүү орохыг хүлээхгүй татна. */
  eager?: boolean;
}) {
  // Алдаа өгсөн src-г санана — src солигдвол (галерейд өөр зураг сонгоход)
  // автоматаар дахин оролдоно.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (!src || failedSrc === src) {
    return <ImagePlaceholder className={className} />;
  }

  const classes = [
    className,
    "bg-surface",
    className.includes("object-") ? "" : "object-cover",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      // Серверээс ирсэн зураг hydrate хийхээс өмнө алдаа өгсөн бол onError дуудагдахгүй.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailedSrc(src);
      }}
      onError={() => setFailedSrc(src)}
      className={classes}
    />
  );
}
