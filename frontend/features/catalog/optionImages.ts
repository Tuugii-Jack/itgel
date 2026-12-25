import type { ProductOption } from "@/types";

/** Сонголтын утгын зураг, маягтын талд. `option.images` — утга → барааны зургийн хаяг. React-гүй, тестлэгдэнэ. */

/** `url` null бол холбоосыг авна. Нэг зургийг олон утгад холбож болно. */
export const linkImage = (option: ProductOption, value: string, url: string | null): ProductOption => ({
  ...option,
  images: Object.fromEntries([...Object.entries(option.images ?? {}).filter(([key]) => key !== value), ...(url ? [[value, url]] : [])]),
});

/** Нэр нь солигдоход зураг нь дагана. Өмнө хассан ижил нэртэй утгынх нь үлдэхгүй. */
export const renameValue = (option: ProductOption, from: string, to: string): ProductOption => ({
  ...option,
  values: option.values.map((value) => (value === from ? to : value)),
  ...(option.images && { images: Object.fromEntries(Object.entries(option.images).filter(([key]) => key !== to).map(([key, url]) => [key === from ? to : key, url])) }),
});

/** Барааны зургаас хасагдсан бол холбоосгүй. */
export const valueImage = (option: ProductOption, value: string, images: readonly string[]): string | null => {
  const url = option.images?.[value];
  return url && images.includes(url) ? url : null;
};

/** Энэ зургийг хэрэглэж буй утгууд. */
export const valuesWith = (options: readonly ProductOption[], url: string): string[] =>
  options.flatMap((option) => option.values.filter((value) => option.images?.[value] === url));

/** Нэрийг нь бичиж байгаа, хараахан дуусгаагүй утга. */
export type Renaming = { index: number; from: string; to: string };

/** Нэрээ бичээд шууд «Хадгалах» дарсан: бичсэнийг нь хэрэглэнэ. Хоосон, давхардсан нэр бол хуучнаараа. */
export const withRename = (options: ProductOption[], renaming: Renaming | null): ProductOption[] =>
  options.map((option, i) => {
    const to = renaming?.to.trim();
    return renaming && to && i === renaming.index && option.values.includes(renaming.from) && !option.values.includes(to) ? renameValue(option, renaming.from, to) : option;
  });
