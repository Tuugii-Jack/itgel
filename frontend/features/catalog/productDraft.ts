import { appendOptionValues } from "@/lib/adminWorkflow";
import type { AdminProduct, ProductOption, SizeChartRow } from "@/types";
import { comboBody, comboProblem, seedCombos, type ComboRow } from "./comboDraft";

/** Барааны маягт: бичсэнээс сервер рүү явах хэлбэр. Хэмжээ нь backend/src/modules/catalog/productFields.ts-тэй ижил. React-гүй. */
export const IMAGE_COUNT_MAX = 30;
export const NAME_MAX = 160;
const DESCRIPTION_MAX = 4000, OPTIONS_MAX = 12, VALUES_MAX = 40, WORD_MAX = 40, SIZE_MAX = 20, CHART_MAX = 30;

export type ProductDraft = { name: string; description: string; categoryId: string; options: ProductOption[]; combos: ComboRow[]; sizeChart: SizeChartRow[] };

export function seedProduct(product: AdminProduct | null, firstCategory: string): ProductDraft {
  const legacy: ProductOption[] = [{ name: "Хэмжээ", values: product?.sizes ?? [] }, { name: "Өнгө", values: product?.colors ?? [] }].filter((option) => option.values.length > 0);
  const options = (product?.options?.length ? product.options : legacy).map((option) => ({ ...option, values: [...option.values], ...(option.images && { images: { ...option.images } }) }));
  return {
    name: product?.name ?? "",
    description: product?.description ?? "",
    categoryId: product?.categoryId ?? firstCategory,
    options,
    combos: seedCombos(options, product?.combos),
    sizeChart: product?.sizeChart ?? [],
  };
}

/** Бичээд «Нэмэх» дараагүй утгыг ч хамт хадгална: `typed[i]` — i-р төрлийн нүдэнд үлдсэн бичвэр. */
export const withTyped = (options: ProductOption[], typed: readonly (string | undefined)[]): ProductOption[] =>
  options.map((option, i) => (typed[i]?.trim() ? { ...option, values: appendOptionValues(option.values, typed[i]!) } : option));

/** Зургийн талбар байхгүй бол илгээхгүй: сервер өмнөх холбоосыг хэвээр үлдээнэ. Барааны зургаас хасагдсаныг холбохгүй. */
const linksOf = ({ images: links, values }: ProductOption, images: string[]) =>
  links && { images: Object.fromEntries(values.filter((value) => value.trim() && images.includes(links[value] ?? "")).map((value) => [value.trim(), links[value]!])) };

/** `hadDescription`, `hadCombos` — өмнө тайлбар, хослолын тохиргоотой байсан: арилгасныг нь сервер мэдэхийн тулд хоосноор нь илгээнэ. */
export function productBody(draft: ProductDraft, images: string[], hadDescription = false, hadCombos = false) {
  const combos = comboBody(draft.options, draft.combos, images);
  return {
    name: draft.name.trim() || "Шинэ бараа",
    description: draft.description.trim() || (hadDescription ? "" : undefined),
    categoryId: draft.categoryId,
    images,
    options: draft.options.map((option) => ({ name: option.name.trim(), values: option.values.map((value) => value.trim()).filter(Boolean), ...linksOf(option, images) })).filter((option) => option.name && option.values.length > 0),
    ...((combos.length > 0 || hadCombos) && { combos }),
    // Нэмээд бөглөөгүй мөр хадгалалтыг зогсоохгүй.
    sizeChart: draft.sizeChart.map(({ size, heightRange, chestCm }) => ({ size, heightRange, chestCm })).filter((row) => row.size.trim() || row.heightRange?.trim() || row.chestCm?.trim()),
  };
}

/** Сервер татгалзахаас өмнө юуг засахыг хэлнэ. */
export function productProblem(draft: ProductDraft): string | null {
  if (!draft.name.trim()) return "Барааны нэрээ бичнэ үү.";
  if (!draft.categoryId) return "Ангиллаа сонгоно уу.";
  if (draft.name.trim().length > NAME_MAX) return `Нэр ${NAME_MAX} тэмдэгтээс урт байна.`;
  if (draft.description.trim().length > DESCRIPTION_MAX) return `Тайлбар ${DESCRIPTION_MAX} тэмдэгтээс урт байна.`;
  const { options, sizeChart } = productBody(draft, []);
  const unnamed = draft.options.find((option) => !option.name.trim() && option.values.length > 0);
  if (unnamed) return `«${unnamed.values[0]}» утгатай төрөлдөө нэр өгнө үү.`;
  // `productBody` утгагүй төрлийг илгээдэггүй: хэлэхгүй бол бичсэн төрөл нь чимээгүй алга болно.
  const empty = draft.options.find((option) => option.name.trim() && !option.values.some((value) => value.trim()));
  if (empty) return `«${empty.name.trim()}» төрөлд утга нэмнэ үү эсвэл хасна уу.`;
  if (new Set(options.map((option) => option.name)).size < options.length) return "Ижил нэртэй хоёр төрөл байна.";
  if (options.length > OPTIONS_MAX) return `Төрөл ${OPTIONS_MAX}-оос олон байна.`;
  const long = options.flatMap((option) => [option.name, ...option.values]).find((word) => word.length > WORD_MAX);
  if (long) return `«${long.slice(0, 30)}…» хэт урт: ${WORD_MAX} тэмдэгтэд багтаана.`;
  if (options.some((option) => option.values.length > VALUES_MAX)) return `Нэг төрөлд ${VALUES_MAX} хүртэл утга орно.`;
  const combo = comboProblem(draft.options, draft.combos);
  if (combo) return combo;
  if (sizeChart.some((row) => !row.size.trim())) return "Хэмжээний хүснэгтийн мөр бүрд хэмжээгээ бичнэ үү.";
  if (sizeChart.some((row) => row.size.trim().length > SIZE_MAX)) return `Хүснэгтийн хэмжээ ${SIZE_MAX} тэмдэгтээс урт байна.`;
  return sizeChart.length > CHART_MAX ? `Хэмжээний хүснэгт ${CHART_MAX} мөрөөс олон байна.` : null;
}
