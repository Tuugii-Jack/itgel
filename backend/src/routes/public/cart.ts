import { Router } from 'express';
import { z } from 'zod';
import { isAppError } from '../../lib/errors.js';
import { normalizeSelections } from '../../lib/options.js';
import { asyncHandler, validate } from '../../middleware/validate.js';
import { checkOrderable, loadCheckout } from '../../modules/orders/checkoutLines.js';
import { snapshotOrderLines } from '../../modules/orders/lineSnapshots.js';
import { checkoutLineBody, MAX_CHECKOUT_LINES } from './orders.js';

export const publicCartRouter = Router();

const quoteBody = z.object({ items: z.array(checkoutLineBody).min(1).max(MAX_CHECKOUT_LINES) });

/**
 * POST /api/cart/quote — сагсны бүх мөрийн одоогийн үнэ, үлдэгдэл нэг хариугаар. Юу ч бичихгүй.
 * Захиалга үүсгэхтэй ижил дүрмээр бодно: эндээс авсан үнийг `expectedPrice` болгож илгээнэ.
 */
publicCartRouter.post(
  '/quote',
  validate({ body: quoteBody }),
  asyncHandler(async (req, res) => {
    const { items } = req.body as z.infer<typeof quoteBody>;
    const checkout = await loadCheckout(items);
    const data = items.map((item) => {
      const line = { productId: item.productId, selections: normalizeSelections(item) };
      try {
        const { stock } = checkOrderable(item, checkout);
        if (stock === null || stock > 0) {
          const [priced] = snapshotOrderLines([{ ...item, qty: 1 }], checkout.byId);
          return { ...line, available: true, price: priced!.unitPrice, stock };
        }
      } catch (error) {
        if (!isAppError(error)) throw error;
        // Бараа нь зарагдсаар байгаа, зөвхөн энэ хослол байхгүй: хэрэглэгч өөр сонголт авч болохыг мэднэ.
        const reason = (error.details as { code?: string } | undefined)?.code === 'COMBO_UNAVAILABLE' ? { reason: 'COMBO_UNAVAILABLE' as const } : {};
        return { ...line, available: false, price: null, stock: null, ...reason };
      }
      return { ...line, available: false, price: null, stock: null };
    });
    res.json({ data });
  }),
);
