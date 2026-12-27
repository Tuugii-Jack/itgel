import type { Prisma } from '@prisma/client';
import { badRequest } from '../../lib/errors.js';
import { savedCombos, type Combo } from '../../lib/combos.js';
import { optionsFromVariants, variantRowsFromOptions, type ProductOption } from '../../lib/options.js';

/** Нэг барааны зургийн дээд тоо. frontend/features/catalog/productDraft.ts `IMAGE_COUNT_MAX`-тай ижил. */
export const MAX_PRODUCT_IMAGES = 30;
export const TOO_MANY_IMAGES = `Нэг бараанд дээд тал нь ${MAX_PRODUCT_IMAGES} зураг.`;

type Linked = { kind: string; value: string; imageUrl: string | null };
const keyOf = (row: { kind: string; value: string }) => JSON.stringify([row.kind, row.value]);

/**
 * Хадгалах variant мөрүүд. Төрөлд `images` ирээгүй бол (шинэчлэлээс өмнө нээсэн хуудас) `before`-оос нэрээр нь авна,
 * ирсэн бол яг тэр: дутуу утга холбоосгүй болно. `images` — барааны зургууд: өөр зураг холбохгүй.
 */
export function linkedVariantRows(options: ProductOption[], images: string[], before: Linked[] = []) {
  const own = new Set(images);
  const kept = new Map(before.map((row) => [keyOf(row), row.imageUrl]));
  const given = new Map(options.map((option) => [option.name.trim(), option.images]));
  return variantRowsFromOptions(options).map((row) => {
    const chosen = given.get(row.kind);
    const url = (chosen ? chosen[row.value] : kept.get(keyOf(row))) ?? null;
    if (chosen && url && !own.has(url)) {
      throw badRequest(`«${row.value}»-д холбосон зураг энэ барааных биш. Зургаа эхлээд энэ бараанд оруулна уу.`);
    }
    return { ...row, imageUrl: url && own.has(url) ? url : null };
  });
}

/**
 * Барааны зураг, сонголтыг хамт хадгална: барааны мөрийг түгждэг тул зургийг нь хасах, холбох зэрэг ирсэн ч байхгүй зураг
 * руу заасан холбоос үлдэхгүй. `options`, `images`, `combos`-ийн ирээгүйг нь хөндөхгүй; байхгүй болсон сонголтын хослол хаягдана.
 */
export async function saveOptionsAndImages(
  tx: Prisma.TransactionClient,
  productId: string,
  { options, images, combos }: { options?: ProductOption[]; images?: string[]; combos?: Combo[] },
): Promise<void> {
  if (!options && !images && !combos) return;
  await tx.$queryRaw`SELECT "id" FROM "Product" WHERE "id" = ${productId} FOR UPDATE`;
  if (images) await tx.product.update({ where: { id: productId }, data: { images } });
  if (options) {
    const product = await tx.product.findUniqueOrThrow({
      where: { id: productId },
      select: { images: true, variants: { select: { kind: true, value: true, imageUrl: true } } },
    });
    const rows = linkedVariantRows(options, product.images, product.variants);
    await tx.productVariant.deleteMany({ where: { productId } });
    await tx.productVariant.createMany({ data: rows.map((row) => ({ ...row, productId })) });
  } else if (images) {
    await tx.productVariant.updateMany({ where: { productId, imageUrl: { notIn: images } }, data: { imageUrl: null } });
  }
  const saved = await tx.product.findUniqueOrThrow({
    where: { id: productId },
    select: { images: true, combos: true, variants: { select: { kind: true, value: true, sortOrder: true } } },
  });
  await tx.product.update({ where: { id: productId }, data: { combos: savedCombos(optionsFromVariants(saved.variants), saved.images, combos, saved.combos) } });
}
