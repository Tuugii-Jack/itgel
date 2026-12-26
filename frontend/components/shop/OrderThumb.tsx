import { ProductImage } from "@/components/ProductImage";

/** Захиалгын мөрийн зураг. Нэр нь хажууд нь байдаг тул дэлгэц уншигчид давтахгүй. */
export const OrderThumb = ({ src }: { src?: string | null }) => (
  <ProductImage src={src} alt="" sizes="84px" className="block size-[72px] shrink-0 rounded-[12px] lg:size-[84px]" />
);
