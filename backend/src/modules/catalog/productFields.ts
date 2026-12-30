import { z } from 'zod';
import { dateInput, MAX_INT, priceInput } from '../../lib/inputs.js';
import type { Combo } from '../../lib/combos.js';
import { MAX_PRODUCT_IMAGES, TOO_MANY_IMAGES } from './optionImages.js';

/** Админ болон лизингийн барааны нийтлэг Zod — HTTP route-оос тусдаа. */

export const productStatus = z.enum([
  'ACTIVE',
  'HIDDEN',
  'DRAFT',
  'CLOSED',
  'SOLD_OUT',
  'ARCHIVED',
]);

export const sizeChartSchema = z.array(
  z.object({
    size: z.string().trim().min(1).max(20),
    heightRange: z.string().trim().max(40).default(''),
    chestCm: z.string().trim().max(40).default(''),
  }),
);

export const productImages = z.array(z.string().url()).max(MAX_PRODUCT_IMAGES, TOO_MANY_IMAGES);

const comboRow = z
  .object({
    selections: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)),
    price: priceInput('Үнэ', 100_000_000).nullish(),
    image: z.string().url().nullish(),
    unavailable: z.boolean().nullish(),
  })
  .transform(({ selections, price, image, unavailable }): Combo => ({ selections, ...(price && { price }), ...(image && { image }), ...(unavailable && { unavailable: true }) }));

/** Загварын талбарууд — тойрог болгонд давтагдахгүй хэсэг. */
export const templateFields = {
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(4000).optional(),
  categoryId: z.string().min(1),
  images: productImages.default([]),
  options: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(40),
        values: z.array(z.string().trim().min(1).max(40)).max(40),
        /** Утга → зураг. Ирээгүй бол өмнөх холбоос хэвээр (`optionImages.ts`). */
        images: z.record(z.string().trim().min(1).max(40), z.string().url()).optional(),
      }),
    )
    .max(12)
    .default([]),
  /** Хослол бүрийн үнэ (шинэ гаргалтад санал болгоно), зураг, «Байхгүй». Ирээгүй бол өмнөх нь хэвээр. */
  combos: z.array(comboRow).max(400).optional(),
  /** Хуучин клиент — options руу хөрвүүлнэ. */
  sizes: z.array(z.string().trim().min(1).max(40)).max(40).optional(),
  colors: z.array(z.string().trim().min(1).max(40)).max(40).optional(),
  sizeChart: sizeChartSchema.max(30).default([]),
};

export const optionPriceRow = z
  .object({
    kind: z.string().trim().max(40).optional().default(''),
    value: z.string().trim().max(40).optional().default(''),
    selections: z
      .record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40))
      .optional(),
    sellPrice: priceInput('Үнэ', 100_000_000),
    costPrice: priceInput('Өртөг', 100_000_000).default(0),
  })
  .refine(
    (row) =>
      (row.selections && Object.keys(row.selections).length > 0) ||
      (row.kind.trim().length > 0 && row.value.trim().length > 0),
    { message: 'Сонголтын үнэ — selections эсвэл kind+value.' },
  );

export const skuStockRow = z.object({
  selections: z.record(z.string().trim().min(1).max(40), z.string().trim().min(1).max(40)),
  stock: z.number().int().min(0).max(1_000_000),
});

export const roundFields = {
  costPrice: priceInput('Өртөг'),
  sellPrice: priceInput('Үнэ'),
  stock: z.coerce.number().int().min(0).max(MAX_INT, 'Үлдэгдэл хэт их байна.').default(0),
  closeAt: dateInput.nullable().optional(),
  /** null — шууд нээлттэй. */
  startAt: dateInput.nullable().optional(),
  showBeforeStart: z.boolean().optional(),
  leadMinDays: z.coerce.number().int().min(0).max(365).optional(),
  leadMaxDays: z.coerce.number().int().min(0).max(365).optional(),
  status: productStatus.default('DRAFT'),
  note: z.string().trim().max(300).optional(),
  optionPrices: z.array(optionPriceRow).max(400).optional(),
  skuStocks: z.array(skuStockRow).max(400).optional(),
};
