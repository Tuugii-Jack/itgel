"use client";

import { useEffect, useState } from "react";

/** Захиалгын кодыг агуулсан QR — цагаан дэвсгэр дээр. */
export function Qr({ value, size = 160, bare, label = "Захиалгын QR код" }: { value: string; label?: string; size?: number; /** Цагаан дэвсгэр, хүрээ нь эцэг дээрээ бий. */ bare?: boolean }) {
  const [svg, setSvg] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    // QR харагдах хуудсанд л татагдана: сагс, профайлын эхний ачааллыг хүндрүүлэхгүй.
    import("qrcode").then(({ default: QRCode }) => QRCode.toString(value, {
      type: "svg",
      margin: 0,
      width: size,
      color: { dark: "#1C1917", light: "#FFFFFF" },
      errorCorrectionLevel: "M",
    }))
      .then((out) => {
        if (!cancelled) setSvg(out);
      })
      .catch(() => {
        if (!cancelled) setSvg(null);
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  return (
    <div
      className={`flex items-center justify-center bg-white ${bare ? "size-full" : "rounded-[8px] border border-line p-2"}`}
      style={bare ? undefined : { width: size + 20, height: size + 20 }}
      role="img"
      aria-label={label}
    >
      {svg ? (
        <div className={bare ? "size-full [&>svg]:size-full" : ""} style={bare ? undefined : { width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />
      ) : (
        // Ижил хэмжээтэй: QR орж ирэхэд юу ч хөдлөхгүй.
        <div className={`grid place-items-center text-[12px] text-muted ${bare ? "size-full" : ""}`}>QR…</div>
      )}
    </div>
  );
}
