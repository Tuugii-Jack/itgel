import type { OptionType, ProductOption } from "@/types";
import { OPTION_PRESETS } from "@/lib/options";

/** Барааны төрлийн бэлэн жагсаалтын дүрэм. backend/src/modules/catalog/optionTypes.ts-тэй ижил. React-гүй. */
export const TYPE_NAME_MAX = 40;
/** Серверээс ирэх хүртэл, эсвэл ирээгүй бол үндсэн нэрс. */
export const BASE_TYPES: readonly OptionType[] = OPTION_PRESETS.map((name) => ({ id: null, name }));

/** Том, жижиг үсэг, илүү зайгаар ялгаатай нэр нэг төрөл. */
export const typeKey = (name: string): string => name.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
export const hasType = (options: readonly Pick<ProductOption, "name">[], name: string): boolean => options.some((option) => typeKey(option.name) === typeKey(name));
/** Энэ бараанд хараахан нэмээгүй нь. */
export const typesLeft = (types: readonly OptionType[], options: readonly Pick<ProductOption, "name">[]): OptionType[] => types.filter((type) => !hasType(options, type.name));
/** Дөнгөж нэмсэн, хассан нь жагсаалт дахин татахгүйгээр. */
export const withType = (types: readonly OptionType[], added: OptionType): OptionType[] => (types.some((type) => typeKey(type.name) === typeKey(added.name)) ? [...types] : [...types, added]);
