import { Router, raw as rawBody } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { MAX_INT } from '../../lib/inputs.js';
import { prisma } from '../../prisma.js';
import { closeExpiredIfDue } from '../../cron/index.js';
import { byName } from '../../lib/alphabet.js';
import { combosOf, savedCombos } from '../../lib/combos.js';
import { audit } from '../../lib/audit.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { actorOf } from '../../middleware/auth.js';
import { asyncHandler, query, validate } from '../../middleware/validate.js';
import { replaceRoundOptionPrices, type OptionPriceRow } from '../../lib/optionPrices.js';
import { replaceRoundSkuStocks, skuStockSum, type SkuStockRow } from '../../lib/skuStock.js';
import { selectionsOf, type ProductOption } from '../../lib/options.js';
import { linkedVariantRows, MAX_PRODUCT_IMAGES, saveOptionsAndImages, TOO_MANY_IMAGES } from '../../modules/catalog/optionImages.js';
import { assertStartAt } from '../../modules/catalog/roundStart.js';
import { roundStats } from '../../services/roundStats.js';
import { adminProduct } from '../../services/serialize.js';
import { presignProductImage, uploadProductImage } from '../../services/storage.js';
import {
  productStatus,
  roundFields,
  templateFields,
  productImages,
} from '../../modules/catalog/productFields.js';

export const adminProductsRouter = Router();

export { productStatus, roundFields };

const idParams = z.object({ id: z.string().min(1) });

/** Бараа үүсгэх — зөвхөн загвар. Үнэ, огноо нь тусад нь «гаргалт»-аар нэмэгдэнэ. */
const createBody = z.object(templateFields);

/** Загварыг засах — үнэ, төлөв энд БАЙХГҮЙ, тэдгээр нь тойрог дээр. */
const updateBody = z.object(templateFields).partial();

const listQuery = z.object({
  status: productStatus.optional(),
  category: z.string().min(1).optional(),
  type: z.enum(['order', 'ready']).optional(),
  q: z.string().trim().min(1).max(100).optional(),
  includeDeleted: z.coerce.boolean().default(false),
  view: z.enum(['templates']).optional(),
  /** `name` — монгол А-Я, бүх хуудсаар. Өгөхгүй бол сүүлд зассан нь эхэнд: гаргалтын жагсаалтууд өөрсдөө эрэмбэлдэг. */
  sort: z.enum(['name']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

const roundInclude = {
  category: true,
  variants: { orderBy: { sortOrder: 'asc' } },
  sizeChart: { orderBy: { sortOrder: 'asc' } },
  rounds: {
    where: { deletedAt: null },
    orderBy: { roundNo: 'desc' },
    include: { batch: { select: { id: true, name: true, stage: true } }, optionPrices: true, skuStocks: true },
  },
} satisfies Prisma.ProductInclude;

/**
 * Нэг хуудсанд орох бараанууд. Сан монгол цагаан толгойгоор эрэмбэлж чадахгүй тул А-Я-д бүх нэрийг уншиж эндээс
 * эрэмбэлнэ: хуудас бүрийг тусад нь эрэмбэлбэл хуудас хооронд дараалал эвдэрнэ.
 */
async function pageOf(where: Prisma.ProductWhereInput, q: z.infer<typeof listQuery>): Promise<{
  total: number;
  args: Pick<Prisma.ProductFindManyArgs, 'where' | 'orderBy' | 'skip' | 'take'>;
  arrange: <T extends { id: string }>(rows: T[]) => T[];
}> {
  const skip = (q.page - 1) * q.pageSize;
  if (q.sort !== 'name') {
    return {
      total: await prisma.product.count({ where }),
      args: { where, orderBy: { updatedAt: 'desc' }, skip, take: q.pageSize },
      arrange: (rows) => rows,
    };
  }
  const names = (await prisma.product.findMany({ where, select: { id: true, name: true } })).sort(byName);
  const ids = names.slice(skip, skip + q.pageSize).map((row) => row.id);
  const place = new Map(ids.map((id, i) => [id, i]));
  return {
    total: names.length,
    args: { where: { id: { in: ids } } },
    arrange: (rows) => rows.sort((a, b) => place.get(a.id)! - place.get(b.id)!),
  };
}

/**
 * Барааны жагсаалт — загвар бүр тойргуудынхаа хамт.
 * Шүүлтүүр нь тойрог дээр ажиллана: «идэвхтэй бараа» гэдэг нь идэвхтэй
 * тойрогтой бараа гэсэн үг.
 */
adminProductsRouter.get(
  '/',
  validate({ query: listQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof listQuery>>(req);
    if (q.view !== 'templates') await closeExpiredIfDue();

    const roundFilter: Prisma.ProductRoundWhereInput = {
      deletedAt: null,
      ...(q.status ? { status: q.status } : {}),
      ...(q.type === 'order' ? { closeAt: { not: null } } : {}),
      ...(q.type === 'ready' ? { closeAt: null } : {}),
    };
    const filteringRounds = Boolean(q.status || q.type);

    const where: Prisma.ProductWhereInput = {
      ...(q.includeDeleted ? {} : { deletedAt: null }),
      ownerKind: 'SHOP',
      ...(q.category ? { categoryId: q.category } : {}),
      ...(q.q ? { name: { contains: q.q, mode: 'insensitive' } } : {}),
      ...(filteringRounds ? { rounds: { some: roundFilter } } : {}),
    };

    const { total, args, arrange } = await pageOf(where, q);

    // The template editor needs names/options/images, not every release's
    // option prices, stock matrix and order statistics.
    if (q.view === 'templates') {
      const products = arrange(await prisma.product.findMany({
        ...args,
        include: {
          category: true, variants: { orderBy: { sortOrder: 'asc' } }, sizeChart: { orderBy: { sortOrder: 'asc' } },
          _count: { select: { rounds: { where: { deletedAt: null } } } },
        },
      }));
      res.json({ data: products.map((product) => ({ ...adminProduct(product), roundCount: product._count.rounds })),
        meta: { total, page: q.page, pageSize: q.pageSize, pages: Math.ceil(total / q.pageSize) } });
      return;
    }

    const products = arrange(await prisma.product.findMany({ ...args, include: roundInclude }));

    const stats = await roundStats(products.flatMap((p) => p.rounds.map((r) => r.id)));

    res.json({
      data: products.map((p) => adminProduct(p, new Date(), stats)),
      meta: { total, page: q.page, pageSize: q.pageSize, pages: Math.ceil(total / q.pageSize) },
    });
  }),
);

adminProductsRouter.get(
  '/:id',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: roundInclude,
    });
    if (!product || product.ownerKind !== 'SHOP') throw notFound('Бараа олдсонгүй.');
    const stats = await roundStats(product.rounds.map((r) => r.id));
    res.json({ data: adminProduct(product, new Date(), stats) });
  }),
);

adminProductsRouter.post(
  '/',
  validate({ body: createBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof createBody>;

    const category = await prisma.category.findFirst({
      where: { id: body.categoryId, deletedAt: null },
    });
    if (!category) throw badRequest('Ангилал олдсонгүй.');

    const options = resolveOptions(body);

    const product = await prisma.product.create({
      data: {
        name: body.name,
        description: body.description ?? null,
        categoryId: body.categoryId,
        images: body.images,
        ownerKind: 'SHOP',
        variants: { create: linkedVariantRows(options, body.images) },
        combos: savedCombos(options, body.images, body.combos),
        sizeChart: { create: body.sizeChart.map((row, i) => ({ ...row, sortOrder: i })) },
      },
      include: roundInclude,
    });

    await audit({
      actor: actorOf(req),
      action: 'CREATE',
      entity: 'Product',
      entityId: product.id,
      after: adminProduct(product),
    });

    res.status(201).json({ data: adminProduct(product) });
  }),
);

/** Загварыг засах — бүх тойрогт нэгэн зэрэг нөлөөлнө (нэр, зураг, хэмжээ). */
adminProductsRouter.patch(
  '/:id',
  validate({ params: idParams, body: updateBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof updateBody>;

    const before = await prisma.product.findFirst({
      where: { id: req.params.id, deletedAt: null, ownerKind: 'SHOP' },
      include: roundInclude,
    });
    if (!before) throw notFound('Бараа олдсонгүй.');

    if (body.categoryId) {
      const category = await prisma.category.findFirst({
        where: { id: body.categoryId, deletedAt: null },
      });
      if (!category) throw badRequest('Ангилал олдсонгүй.');
    }

    const after = await prisma.$transaction(async (tx) => {
      const givesOptions = body.options !== undefined || body.sizes !== undefined || body.colors !== undefined;
      await saveOptionsAndImages(tx, before.id, { options: givesOptions ? resolveOptions(body) : undefined, images: body.images, combos: body.combos });

      if (body.sizeChart) {
        await tx.sizeChartRow.deleteMany({ where: { productId: before.id } });
        await tx.sizeChartRow.createMany({
          data: body.sizeChart.map((row, i) => ({ ...row, productId: before.id, sortOrder: i })),
        });
      }

      return tx.product.update({
        where: { id: before.id },
        data: {
          name: body.name,
          description: body.description,
          categoryId: body.categoryId,
        },
        include: roundInclude,
      });
    });

    await audit({
      actor: actorOf(req),
      action: 'UPDATE',
      entity: 'Product',
      entityId: after.id,
      before: adminProduct(before),
      after: adminProduct(after),
    });

    res.json({ data: adminProduct(after) });
  }),
);

/**
 * POST /:id/rounds — «дахин гаргах».
 *
 * Хамгийн сүүлийн тойргийн үнэ, хүлээх хоногийг анхдагчаар авна, тиймээс
 * ихэнхдээ зөвхөн шинэ хаах огноогоо өгөхөд хангалттай. Хуучин тойргийг
 * огт хөндөхгүй — түүн рүү холбогдсон захиалгууд хэвээрээ үлдэнэ.
 */
adminProductsRouter.post(
  '/:id/rounds',
  validate({
    params: idParams,
    body: z
      .object({
        costPrice: roundFields.costPrice.optional(),
        sellPrice: roundFields.sellPrice.optional(),
        stock: z.coerce.number().int().min(0).max(MAX_INT, 'Үлдэгдэл хэт их байна.').optional(),
        closeAt: roundFields.closeAt,
        startAt: roundFields.startAt,
        showBeforeStart: roundFields.showBeforeStart,
        leadMinDays: roundFields.leadMinDays,
        leadMaxDays: roundFields.leadMaxDays,
        status: productStatus.optional(),
        note: roundFields.note,
        /** Хоосон үүсгээд дараа нь багцтай холбож болно. */
        batchId: z.string().min(1).nullable().optional(),
        optionPrices: roundFields.optionPrices,
        skuStocks: roundFields.skuStocks,
      })
      .default({}),
  }),
  asyncHandler(async (req, res) => {
    const body = req.body as {
      costPrice?: number;
      sellPrice?: number;
      stock?: number;
      closeAt?: Date | null;
      startAt?: Date | null;
      showBeforeStart?: boolean;
      leadMinDays?: number;
      leadMaxDays?: number;
      status?: z.infer<typeof productStatus>;
      note?: string;
      batchId?: string | null;
      optionPrices?: OptionPriceRow[];
      skuStocks?: SkuStockRow[];
    };

    const product = await prisma.product.findFirst({
      where: { id: req.params.id, deletedAt: null, ownerKind: 'SHOP' },
      include: {
        rounds: {
          where: { deletedAt: null },
          orderBy: { roundNo: 'desc' },
          take: 1,
          include: { optionPrices: true, skuStocks: true },
        },
      },
    });
    if (!product) throw notFound('Бараа олдсонгүй.');

    const last = product.rounds[0];

    const costPrice = body.costPrice ?? last?.costPrice ?? 0;
    const sellPrice = body.sellPrice ?? last?.sellPrice;
    if (sellPrice === undefined) {
      throw badRequest('Өмнөх гаргалт байхгүй тул үнийг заавал өгнө үү.');
    }
    assertStartAt(body.startAt, body.closeAt ?? null);

    let batchId: string | null = body.batchId === undefined ? null : body.batchId;
    if (batchId) {
      const batch = await prisma.batch.findFirst({
        where: { id: batchId, deletedAt: null, stage: 'IN_TRANSIT' },
      });
      if (!batch) throw badRequest('Багц олдсонгүй, эсвэл захиалга авах шатнаас гарсан.');
    }

    // Дугаарыг зөвхөн өсгөнө — устгасан тойргийн дугаарыг дахин ашиглахгүй.
    const maxNo = await prisma.productRound.aggregate({
      where: { productId: product.id },
      _max: { roundNo: true },
    });

    const skuRows =
      body.skuStocks ??
      last?.skuStocks.map((s) => ({
        selections: selectionsOf(s.selections),
        stock: s.stock,
      }));

    const round = await prisma.$transaction(async (tx) => {
      const created = await tx.productRound.create({
        data: {
          productId: product.id,
          batchId,
          roundNo: (maxNo._max.roundNo ?? 0) + 1,
          costPrice,
          sellPrice,
          stock: skuStockSum(skuRows) ?? body.stock ?? 0,
          reserved: 0,
          available: skuStockSum(skuRows) ?? body.stock ?? 0,
          closeAt: body.closeAt === undefined ? null : body.closeAt,
          startAt: body.startAt,
          showBeforeStart: body.showBeforeStart,
          status: body.status ?? 'DRAFT',
          note: body.note ?? null,
          ownerKind: product.ownerKind,
          ownerAdminId: product.ownerAdminId,
        },
      });
      // Дараачийн мөр ижил хослолын өмнөхийг дарна: барааны маягтын үнэ сүүлийн гаргалтынхаас түрүүлнэ.
      const prices = body.optionPrices ?? [
        ...(last?.optionPrices ?? []),
        ...combosOf(product.combos).flatMap(({ selections, price }) => (price ? [{ selections, sellPrice: price, costPrice: 0 }] : [])),
      ];
      await replaceRoundOptionPrices(tx, created.id, prices);
      await replaceRoundSkuStocks(tx, created.id, skuRows);
      return created;
    });

    await audit({
      actor: actorOf(req),
      action: 'ROUND_CREATE',
      entity: 'ProductRound',
      entityId: round.id,
      after: {
        productId: product.id,
        roundNo: round.roundNo,
        sellPrice,
        closeAt: round.closeAt,
        startAt: round.startAt,
        batchId,
      },
    });

    const full = await prisma.product.findUniqueOrThrow({
      where: { id: product.id },
      include: roundInclude,
    });
    res.status(201).json({ data: adminProduct(full) });
  }),
);

/** Soft delete — захиалгын түүх хэвээр үлдэнэ. Тойргууд нь хамт хаагдана. */
adminProductsRouter.delete(
  '/:id',
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, deletedAt: null, ownerKind: 'SHOP' },
    });
    if (!product) throw notFound('Бараа олдсонгүй.');

    const deleted = await softDelete([product.id]);
    await audit({
      actor: actorOf(req),
      action: 'DELETE',
      entity: 'Product',
      entityId: product.id,
      before: product,
    });

    res.json({ data: { deleted } });
  }),
);

adminProductsRouter.post(
  '/bulk-delete',
  validate({ body: z.object({ ids: z.array(z.string().min(1)).min(1).max(200) }) }),
  asyncHandler(async (req, res) => {
    const { ids } = req.body as { ids: string[] };
    const deleted = await softDelete(ids);

    await audit({
      actor: actorOf(req),
      action: 'BULK_DELETE',
      entity: 'Product',
      entityId: ids.join(','),
      after: { count: deleted },
    });

    res.json({ data: { deleted } });
  }),
);

const imageUploadBody = rawBody({
  type: (req) => {
    const t = req.headers['content-type'] ?? '';
    return t.startsWith('image/') || t.startsWith('application/octet-stream');
  },
  limit: '5mb',
});

/** POST /:id/images/upload — серверээр дамжуулж байршуулна (R2 CORS шаардлагагүй). */
adminProductsRouter.post(
  '/:id/images/upload',
  imageUploadBody,
  validate({ params: idParams }),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, deletedAt: null, ownerKind: 'SHOP' },
    });
    if (!product) throw notFound('Бараа олдсонгүй.');
    if (product.images.length >= MAX_PRODUCT_IMAGES) throw conflict(TOO_MANY_IMAGES);
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw badRequest('Зураг файл илгээнэ үү.');
    }

    const contentType = String(req.headers['content-type'] ?? 'application/octet-stream');
    const stored = await uploadProductImage(product.id, contentType, req.body);
    res.json({ data: stored });
  }),
);

/** POST /:id/images — presigned upload URL. Зураг загвар дээр байна. */
adminProductsRouter.post(
  '/:id/images',
  validate({
    params: idParams,
    body: z.object({
      contentType: z.string().min(3).max(100),
      fileName: z.string().max(200).optional(),
    }),
  }),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, deletedAt: null, ownerKind: 'SHOP' },
    });
    if (!product) throw notFound('Бараа олдсонгүй.');
    if (product.images.length >= MAX_PRODUCT_IMAGES) throw conflict(TOO_MANY_IMAGES);

    const presigned = await presignProductImage(product.id, req.body.contentType);
    res.json({ data: presigned });
  }),
);

/** Байршуулсны дараа зургийн URL-г бүртгэнэ. */
adminProductsRouter.patch(
  '/:id/images',
  validate({
    params: idParams,
    body: z.object({ images: productImages }),
  }),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, deletedAt: null, ownerKind: 'SHOP' },
    });
    if (!product) throw notFound('Бараа олдсонгүй.');

    const { images } = req.body as { images: string[] };
    await prisma.$transaction((tx) => saveOptionsAndImages(tx, product.id, { images }));

    await audit({
      actor: actorOf(req),
      action: 'UPDATE_IMAGES',
      entity: 'Product',
      entityId: product.id,
      before: { images: product.images },
      after: { images },
    });

    res.json({ data: { images } });
  }),
);

/** sizes/colors эсвэл options-оос нэгтгэсэн бүлгүүд. */
function resolveOptions(body: {
  options?: ProductOption[];
  sizes?: string[];
  colors?: string[];
}): ProductOption[] {
  if (body.options && body.options.length > 0) {
    return body.options.filter((o) => o.name.trim() && o.values.some((v) => v.trim()));
  }
  const options: ProductOption[] = [];
  if (body.sizes && body.sizes.length > 0) options.push({ name: 'Хэмжээ', values: body.sizes });
  if (body.colors && body.colors.length > 0) options.push({ name: 'Өнгө', values: body.colors });
  return options;
}

/** Загвар устгахад түүний бүх тойрог хамт хаагдана. */
async function softDelete(ids: string[]): Promise<number> {
  const now = new Date();
  const [result] = await prisma.$transaction([
    prisma.product.updateMany({
      where: { id: { in: ids }, deletedAt: null },
      data: { deletedAt: now },
    }),
    prisma.productRound.updateMany({
      where: { productId: { in: ids }, deletedAt: null },
      data: { deletedAt: now, status: 'ARCHIVED' },
    }),
  ]);
  return result.count;
}
