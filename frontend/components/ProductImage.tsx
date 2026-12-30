"use client";

import { useState } from "react";
import { ImagePlaceholder } from "@/components/ui";
import { smallerImages } from "@/lib/imageSizes";

/**
 * Барааны зураг. Зураггүй эсвэл ачаалагдаагүй үед эвдэрсэн зургийн дүрс
 * харуулахын оронд шугаман placeholder харуулна. Багасгасан хувилбар нь ирэхгүй бол эх зургаа авна.
 */
export function ProductImage({
  src,
  alt,
  className = "",
  eager = false,
  sizes = "auto, 320px",
}: {
  src?: string | null;
  alt: string;
  className?: string;
  /** Хуудас нээхэд шууд харагдах гол зураг — дэлгэц рүү орохыг хүлээхгүй татна. */
  eager?: boolean;
  /** Дэлгэц дээрх өргөн (`<img sizes>`): хөтөч үүгээр хэдэн px-ийн хувилбар татахаа сонгоно. */
  sizes?: string;
}) {
  // Алдаа өгсөн src-г санана — src солигдвол (галерейд өөр зураг сонгоход)
  // автоматаар дахин оролдоно.
  const [failed, setFailed] = useState<{ src: string; original: boolean } | null>(null);
  const lost = src && failed?.src === src ? failed : null;

  if (!src || lost?.original) {
    return <ImagePlaceholder className={className} />;
  }
  const small = lost ? null : smallerImages(src);
  const onFail = () => setFailed({ src, original: !small });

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
      // Эх зураг руу шилжихэд шинэ элемент: хуучин нь унасан төлөвтэйгээ үлдэж, эхийг нь ч унасан гэж тооцно.
      key={small ? "small" : "original"}
      sizes={small ? sizes : undefined}
      srcSet={small?.srcSet}
      src={small?.src ?? src}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      fetchPriority={eager ? "high" : undefined}
      // Серверээс ирсэн зураг hydrate хийхээс өмнө алдаа өгсөн бол onError дуудагдахгүй.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) onFail();
      }}
      onError={onFail}
      className={classes}
    />
  );
}
