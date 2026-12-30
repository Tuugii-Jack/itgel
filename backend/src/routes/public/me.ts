import { Router } from "express";
import { z } from "zod";
import type { Customer } from "@prisma/client";
import { prisma } from "../../prisma.js";
import { badRequest, conflict, forbidden, notFound, unauthorized } from "../../lib/errors.js";
import { toIso } from "../../lib/date.js";
import { orderCanChooseFulfilment } from "../../lib/itemFulfilment.js";
import { FEE_INCLUDE } from "../../lib/arrivedParts.js";
import { requireCustomer, resolveAuth } from "../../middleware/auth.js";
import { asyncHandler, param, query, validate } from "../../middleware/validate.js";
import { readCheckoutIdempotencyKey } from "../../lib/checkoutIdempotency.js";
import { cartPieces, customerCart, changeCartOrder, removeFromCart } from "../../modules/orders/cart.js";
import { MAX_LINE_QTY, setCartLine } from "../../modules/orders/cartLines.js";
import { issueCombinedQr, MAX_COMBINED, verifyCombinedQr } from "../../modules/orders/combinedQr.js";
import { customerGoods, goodsCounts, GOODS_TABS, type GoodsTab } from "../../modules/orders/goods.js";
import { qtyWithCourier } from "../../modules/deliveries/withCourier.js";
import { computeTotals, paymentState } from "../../services/money.js";
import { serializeLeasing } from "../../lib/leasing.js";
import {
  orderContactKindOf,
  publicLeasingContactOf,
  serializeOrderContact,
} from "../../lib/leasingContact.js";
import { customerNextActionOf, isReadyStockOrder } from "../../modules/orders/customerNextAction.js";
import { arrivedGoods } from "../../modules/orders/collect.js";
import { chooseFulfilment, howToGetBody, type HowToGet } from "../../modules/orders/chooseFulfilment.js";
import { CUSTOMER_STATE_LABEL, goodsParts, isOnTheWay, isOrdered, partsText } from "../../modules/orders/state.js";
import { customerTimeline } from "../../modules/orders/timeline.js";
import {
  customerFacingStatusLabel,
  publicDelivery,
  CUSTOMER_REFUNDS,
  LINE_PRODUCT,
  publicOrderItem,
  paidDaysOf,
  refundPayoutDatesFor,
  refundPayoutStatus,
} from "../../services/serialize.js";
import { paidRefundIds } from "../../services/returns.js";
import { customerRateLimit, ipLimiters, RateLimiter } from "../../lib/rateLimit.js";
import { currentLeasingPayGaps, getSettingsCached } from "../../services/settings.js";
import {
  findPendingEmailChange,
  issueEmailChange,
  verifyEmailChange,
} from "../../services/emailChange.js";
import { issuePhoneChange, resendPhoneChange, verifyPhoneChange } from "../../services/phoneChange.js";
import { signCustomerToken } from "../../lib/jwt.js";
import { clearPhoneVerifyCookie, cookieMutationAllowed, readPhoneVerifyCookie, setPhoneVerifyCookie, setSessionCookies } from "../../lib/sessionCookies.js";
import { requireCodeLogin, requireVerifyLogin } from "../../lib/phoneAuthMode.js";
import { finishPhoneChange, forgetFinished, newBrowserSecret, repeatPhoneChange, startPhoneVerification } from "../../services/phoneVerification.js";
import { peekWorkspace } from "../../services/workspaceAuth.js";
import { audit } from "../../lib/audit.js";

export const publicMeRouter = Router();

/**
 * POST /api/me/phone/finish — бусад төхөөрөмж гарна, энэ төхөөрөмж шинэ cookie авна.
 * requireCustomer-ээс ӨМНӨ: солигдсон ч хариу нь хүрээгүй хөтчийн cookie аль хэдийн хүчингүй болсон байдаг.
 */
publicMeRouter.post(
  "/phone/finish",
  requireVerifyLogin,
  validate({ body: z.object({ id: z.string().min(1).max(64) }) }),
  asyncHandler(async (req, res) => {
    if (!cookieMutationAllowed(req, true)) throw forbidden();
    const { id } = req.body as { id: string };
    const auth = await resolveAuth(req, "customer");
    const customer = auth && (await prisma.customer.findUnique({ where: { id: auth.sub } }));
    const repeated = customer ? null : await repeatPhoneChange(id, readPhoneVerifyCookie(req));
    if (!customer && !repeated) throw unauthorized();
    const result = customer
      ? await finishPhoneChange(id, readPhoneVerifyCookie(req), customer)
      : { status: "VERIFIED" as const, customer: repeated! };
    if (result.status !== "VERIFIED") {
      res.json({ data: { status: result.status } });
      return;
    }
    const updated = result.customer;
    setSessionCookies(req, res, {
      customer: signCustomerToken({ sub: updated.id, email: updated.email, phone: updated.phone, tv: updated.tokenVersion }),
    });
    res.json({ data: { status: "VERIFIED", customer: serializeCustomer(updated) } });
  }),
);

publicMeRouter.use(requireCustomer);

const emailChangeLimiter = new RateLimiter(5, 60 * 60 * 1000);
ipLimiters.push(emailChangeLimiter);

function serializeCustomer(c: Customer) {
  return {
    id: c.id,
    email: c.email,
    phone: c.phone,
    name: c.name?.trim() || null,
    emailVerified: Boolean(c.emailVerifiedAt),
    address: {
      district: c.district,
      khoroo: c.khoroo,
      addressText: c.addressText,
    },
    notifications: {
      payment: c.notifyPayment,
      arrival: c.notifyArrival,
      promo: c.notifyPromo,
    },
    bank: {
      name: c.bankName,
      accountNumber: c.bankAccountNumber,
      accountName: c.bankAccountName,
      defaultPayout: c.defaultPayoutBank,
    },
    createdAt: c.createdAt.toISOString(),
  };
}

/** GET /api/me */
publicMeRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const customer = await prisma.customer.findUnique({
      where: { id: req.auth!.sub },
    });
    if (!customer) throw notFound("Хэрэглэгч олдсонгүй.");
    const [workspace, cartCount, goods] = await Promise.all([peekWorkspace(customer.phone), cartPieces(customer.id), goodsCounts(customer.id)]);
    res.json({ data: { ...serializeCustomer(customer), workspace, cartCount, arrivedCount: goods.arrived } });
  }),
);

const patchBody = z.object({
  name: z.string().trim().min(1).max(80).nullable().optional(),
  district: z.string().trim().max(60).nullable().optional(),
  khoroo: z.string().trim().max(30).nullable().optional(),
  addressText: z.string().trim().max(300).nullable().optional(),
  notifyPayment: z.boolean().optional(),
  notifyArrival: z.boolean().optional(),
  notifyPromo: z.boolean().optional(),
  bankName: z.string().trim().max(80).nullable().optional(),
  bankAccountNumber: z.string().trim().max(40).nullable().optional(),
  bankAccountName: z.string().trim().max(80).nullable().optional(),
  defaultPayoutBank: z.boolean().optional(),
});

/** PATCH /api/me — нэр, хаяг, мэдэгдэл, буцаалтын данс. */
publicMeRouter.patch(
  "/",
  validate({ body: patchBody }),
  asyncHandler(async (req, res) => {
    const body = req.body as z.infer<typeof patchBody>;
    const customer = await prisma.customer.update({
      where: { id: req.auth!.sub },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.district !== undefined ? { district: body.district } : {}),
        ...(body.khoroo !== undefined ? { khoroo: body.khoroo } : {}),
        ...(body.addressText !== undefined ? { addressText: body.addressText } : {}),
        ...(body.notifyPayment !== undefined ? { notifyPayment: body.notifyPayment } : {}),
        ...(body.notifyArrival !== undefined ? { notifyArrival: body.notifyArrival } : {}),
        ...(body.notifyPromo !== undefined ? { notifyPromo: body.notifyPromo } : {}),
        ...(body.bankName !== undefined ? { bankName: body.bankName ?? "" } : {}),
        ...(body.bankAccountNumber !== undefined
          ? { bankAccountNumber: body.bankAccountNumber ?? "" }
          : {}),
        ...(body.bankAccountName !== undefined
          ? { bankAccountName: body.bankAccountName ?? "" }
          : {}),
        ...(body.defaultPayoutBank !== undefined
          ? { defaultPayoutBank: body.defaultPayoutBank }
          : {}),
      },
    });
    res.json({ data: serializeCustomer(customer) });
  }),
);

const contactEmail = z
  .string()
  .trim()
  .email()
  .max(120)
  .transform((v) => v.toLowerCase());

/** POST /api/me/email/change — холбоо барих и-мэйл рүү код илгээнэ. Нэвтрэхэд ашиглахгүй. */
publicMeRouter.post(
  "/email/change",
  validate({
    body: z.object({
      email: contactEmail,
    }),
  }),
  asyncHandler(async (req, res) => {
    const { email } = req.body as { email: string };
    const customer = await prisma.customer.findUnique({
      where: { id: req.auth!.sub },
    });
    if (!customer) throw notFound("Хэрэглэгч олдсонгүй.");

    if (email === customer.email && customer.emailVerifiedAt)
      throw badRequest("Шинэ и-мэйл одоогийнтой адил.");
    const taken = await prisma.customer.findUnique({ where: { email } });
    if (taken && taken.id !== customer.id) throw conflict("Энэ и-мэйлээр бүртгэл байна.");

    const hourly = emailChangeLimiter.hit(customer.id, Date.now());
    if (!hourly.allowed) {
      throw badRequest("Хэт олон удаа оролдлоо. Дараа дахин оролдоно уу.");
    }

    const otp = await issueEmailChange(customer, email);

    res.json({
      data: {
        ...otp,
        message: "Шинэ и-мэйл рүү баталгаажуулах код илгээлээ.",
      },
    });
  }),
);

/** POST /api/me/email/verify — зөвхөн өөрийн хүсэлтийн код. Шинэ токен олгохгүй. */
publicMeRouter.post(
  "/email/verify",
  validate({
    body: z.object({
      email: contactEmail,
      code: z.string().regex(/^\d{6}$/, "Код 6 оронтой байна."),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { email, code } = req.body as { email: string; code: string };
    const pending = await findPendingEmailChange(req.auth!.sub, email);
    if (!pending) throw badRequest("Код олдсонгүй. Дахин илгээнэ үү.");
    const updated = await verifyEmailChange(pending, code);
    res.json({ data: serializeCustomer(updated) });
  }),
);

const phoneChangeBody = z.object({
  phone: z
    .string()
    .trim()
    .min(8)
    .max(16),
});

/** POST /api/me/phone/change — шинэ дугаар руу OTP. Хуучин дугаар хэвээр. */
publicMeRouter.post(
  "/phone/change",
  requireCodeLogin,
  validate({ body: phoneChangeBody }),
  asyncHandler(async (req, res) => {
    const { phone } = req.body as { phone: string };
    const customer = await prisma.customer.findUnique({
      where: { id: req.auth!.sub },
    });
    if (!customer) throw notFound("Хэрэглэгч олдсонгүй.");
    const otp = await issuePhoneChange(customer, phone, req.ip);
    res.json({
      data: {
        ...otp,
        message: "Шинэ дугаар руу баталгаажуулах код илгээлээ.",
      },
    });
  }),
);

/** POST /api/me/phone/resend */
publicMeRouter.post(
  "/phone/resend",
  requireCodeLogin,
  validate({ body: phoneChangeBody }),
  asyncHandler(async (req, res) => {
    const { phone } = req.body as { phone: string };
    const customer = await prisma.customer.findUnique({
      where: { id: req.auth!.sub },
    });
    if (!customer) throw notFound("Хэрэглэгч олдсонгүй.");
    const otp = await resendPhoneChange(customer, phone, req.ip);
    res.json({ data: otp });
  }),
);

/** POST /api/me/phone/verify — шинэ сессийн cookie тавина. */
publicMeRouter.post(
  "/phone/verify",
  requireCodeLogin,
  validate({
    body: phoneChangeBody.extend({
      code: z.string().regex(/^\d{6}$/, "Код 6 оронтой байна."),
    }),
  }),
  asyncHandler(async (req, res) => {
    const { phone, code } = req.body as { phone: string; code: string };
    const customer = await prisma.customer.findUnique({
      where: { id: req.auth!.sub },
    });
    if (!customer) throw notFound("Хэрэглэгч олдсонгүй.");
    const updated = await verifyPhoneChange(customer, phone, code);
    setSessionCookies(req, res, {
      customer: signCustomerToken({
        sub: updated.id,
        email: updated.email,
        phone: updated.phone,
        tv: updated.tokenVersion,
      }),
    });
    res.json({ data: { customer: serializeCustomer(updated) } });
  }),
);

/** POST /api/me/phone/start — ШИНЭ дугаараас мессеж илгээж батална. */
publicMeRouter.post(
  "/phone/start",
  requireVerifyLogin,
  validate({ body: phoneChangeBody }),
  asyncHandler(async (req, res) => {
    const customer = await prisma.customer.findUnique({ where: { id: req.auth!.sub } });
    if (!customer) throw notFound("Хэрэглэгч олдсонгүй.");
    const secret = readPhoneVerifyCookie(req) ?? newBrowserSecret();
    const data = await startPhoneVerification({
      phone: (req.body as { phone: string }).phone,
      purpose: "CHANGE_PHONE",
      browserSecret: secret,
      ip: req.ip,
      customer,
    });
    setPhoneVerifyCookie(req, res, secret);
    res.json({ data });
  }),
);

/** POST /api/me/logout-all — энэ хэрэглэгчийн бүх төхөөрөмжийн сессийг хаана. Ажилтны сесс тусдаа. */
publicMeRouter.post(
  "/logout-all",
  asyncHandler(async (req, res) => {
    const customerId = req.auth!.sub;
    await prisma.customer.update({
      where: { id: customerId },
      data: { tokenVersion: { increment: 1 } },
    });
    await forgetFinished(customerId);
    setSessionCookies(req, res, { customer: null });
    clearPhoneVerifyCookie(req, res);
    await audit({
      actor: `customer:${customerId}`,
      action: "AUTH_LOGOUT_ALL",
      entity: "Customer",
      entityId: customerId,
    });
    res.json({ data: { ok: true } });
  }),
);

const removeLimiter = customerRateLimit(30, 10 * 60 * 1000);

const ordersQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

/** GET /api/me/cart — төлөөгүй захиалгууд нь: аль ч төхөөрөмж дээр сагсанд гарна. */
publicMeRouter.get(
  "/cart",
  requireCustomer,
  asyncHandler(async (req, res) => {
    const key = readCheckoutIdempotencyKey(req.headers["idempotency-key"]);
    res.json({ data: await customerCart(req.auth!.sub, await currentLeasingPayGaps(), key ?? undefined) });
  }),
);

const qtyBody = (min: number) => z.object({ qty: z.number().int().min(min).max(MAX_LINE_QTY) });
const cartLineId = z.object({ id: z.string().min(1).max(60) });

/** PATCH /api/me/cart/lines/:id — сагсанд буцсан барааны тоо. */
publicMeRouter.patch(
  "/cart/lines/:id",
  requireCustomer,
  validate({ params: cartLineId, body: qtyBody(1) }),
  asyncHandler(async (req, res) => {
    res.json({ data: await setCartLine(req.auth!.sub, param(req, "id"), (req.body as { qty: number }).qty) });
  }),
);

/** DELETE /api/me/cart/lines/:id */
publicMeRouter.delete(
  "/cart/lines/:id",
  requireCustomer,
  validate({ params: cartLineId }),
  asyncHandler(async (req, res) => {
    res.json({ data: await setCartLine(req.auth!.sub, param(req, "id"), 0) });
  }),
);

/** PATCH /api/me/cart/:code — төлөөгүй захиалгын нэг барааг хасах (0), тоог солих. Үлдсэн бараа сагсанд буцна. */
publicMeRouter.patch(
  "/cart/:code",
  requireCustomer,
  removeLimiter,
  validate({ params: z.object({ code: z.string().min(3).max(20) }), body: qtyBody(0).extend({ itemId: z.string().min(1) }) }),
  asyncHandler(async (req, res) => {
    const { itemId, qty } = req.body as { itemId: string; qty: number };
    res.json({ data: await changeCartOrder(param(req, "code").toUpperCase(), req.auth!.sub, itemId, qty) });
  }),
);

/** DELETE /api/me/cart/:code — мөнгө огт ороогүй захиалгаа сагснаас хасаж цуцална. */
publicMeRouter.delete(
  "/cart/:code",
  requireCustomer,
  removeLimiter,
  validate({ params: z.object({ code: z.string().min(3).max(20) }) }),
  asyncHandler(async (req, res) => {
    await removeFromCart(param(req, "code").toUpperCase(), req.auth!.sub);
    res.json({ data: { removed: true } });
  }),
);

/** POST /api/me/qpay/invoice — хэд хэдэн захиалгын дэлгүүрийн дансны төлбөрт нэг QR. Дүнг сервер бодно. */
publicMeRouter.post(
  "/qpay/invoice",
  requireCustomer,
  customerRateLimit(40, 10 * 60 * 1000),
  validate({ body: z.object({ codes: z.array(z.string().min(3).max(20)).min(1).max(MAX_COMBINED) }).strict() }),
  asyncHandler(async (req, res) => {
    res.status(201).json({ data: await issueCombinedQr(req.auth!.sub, (req.body as { codes: string[] }).codes) });
  }),
);

/** POST /api/me/qpay/:invoiceId/verify — нийтийн QR төлөгдсөн эсэхийг нэг удаа шалгана. */
publicMeRouter.post(
  "/qpay/:invoiceId/verify",
  requireCustomer,
  customerRateLimit(30, 10 * 60 * 1000),
  validate({ params: z.object({ invoiceId: z.string().min(3).max(120) }) }),
  asyncHandler(async (req, res) => {
    res.json({ data: await verifyCombinedQr(req.auth!.sub, param(req, "invoiceId")) });
  }),
);

/** GET /api/me/goods — «Миний захиалга»: бараа бүр нэг мөр, тоо, хуудаслалт сервер дээр. */
publicMeRouter.get(
  "/goods",
  requireCustomer,
  validate({ query: ordersQuery.extend({ state: z.enum(GOODS_TABS).default("all") }) }),
  asyncHandler(async (req, res) => {
    res.json(await customerGoods(req.auth!.sub, query<{ state: GoodsTab; page: number; pageSize: number }>(req), await currentLeasingPayGaps()));
  }),
);

/** GET /api/me/goods/arrived — «Бүгдийг нэг дор авах»: ирсэн бараа, карго, хураамж, хаяг. `code` — нэг захиалгынх. */
publicMeRouter.get(
  "/goods/arrived",
  requireCustomer,
  validate({ query: z.object({ code: z.string().trim().min(3).max(20).transform((value) => value.toUpperCase()).optional() }) }),
  asyncHandler(async (req, res) => {
    res.json({ data: await arrivedGoods(req.auth!.sub, query<{ code?: string }>(req).code) });
  }),
);

/** POST /api/me/goods/fulfilment — өөр өөр захиалгын ирсэн барааг хамт, нэг хаягаар. Бүгд хадгалагдана, эсвэл аль нь ч үгүй. */
publicMeRouter.post(
  "/goods/fulfilment",
  validate({ body: howToGetBody }),
  asyncHandler(async (req, res) => {
    res.json({ data: { orders: await chooseFulfilment(req.auth!.sub, req.body as HowToGet) } });
  }),
);

/** GET /api/me/orders */
publicMeRouter.get(
  "/orders",
  validate({ query: ordersQuery }),
  asyncHandler(async (req, res) => {
    const q = query<z.infer<typeof ordersQuery>>(req);
    const where = { customerId: req.auth!.sub, deletedAt: null };

    const [total, spent, activeCount, orders, settings] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.aggregate({
        where: { ...where, status: { not: "CANCELLED" } },
        _sum: { paidAmount: true, refundedAmount: true },
      }),
      prisma.order.count({
        where: { ...where, status: { notIn: ["HANDED_OVER", "CANCELLED"] } },
      }),
      prisma.order.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
        include: {
          items: { orderBy: { id: 'asc' }, include: { product: LINE_PRODUCT, ...FEE_INCLUDE } },
          batch: true,
          delivery: true,
          payments: CUSTOMER_REFUNDS,
        },
      }),
      getSettingsCached(),
    ]);

    const paidIds = await paidRefundIds(
      req.auth!.sub,
      orders.flatMap((order) =>
        refundPayoutDatesFor(order.payments),
      ),
    );
    const gaps = await currentLeasingPayGaps();
    const out = await qtyWithCourier(prisma, { orderId: { in: orders.map((order) => order.id) } });

    res.json({
      data: orders.map((order) => {
        const dates = refundPayoutDatesFor(order.payments);
        const refund = refundPayoutStatus(dates, paidDaysOf(order.payments, paidIds));
        const leasing = serializeLeasing(order, gaps);
        const totals = computeTotals(order);
        return {
          code: order.code,
          status: order.status,
          statusLabel: customerFacingStatusLabel(order, order),
          subtotal: order.subtotal,
          deliveryFee: order.deliveryFee,
          storageFee: order.storageFee,
          cargoFee: order.cargoFee,
          cargoPayMethod:
            order.cargoPayMethod === "CASH" || order.cargoPayMethod === "QPAY"
              ? order.cargoPayMethod
              : null,
          paidAmount: order.paidAmount,
          refundedAmount: order.refundedAmount,
          dueAmount: order.dueAmount,
          paymentState: paymentState(totals),
          ...leasing,
          contact: serializeOrderContact({
            kind: orderContactKindOf(order),
            shop: settings,
            leasing: publicLeasingContactOf(settings),
          }),
          fulfilment: order.fulfilment,
          canChooseFulfilment: orderCanChooseFulfilment(order),
          itemCount: order.items.reduce((sum, i) => sum + i.qty, 0),
          items: order.items.map((item) => ({
            ...publicOrderItem(item, { rows: order.payments, paidIds }),
            /** Ирээгүй ширхэг нь багцаар замд гарсан. Захиалгын бусад бараа хараахан гараагүй байж болно. */
            onTheWay: isOnTheWay(order, item),
            stateLabel: partsText(goodsParts(order, item), CUSTOMER_STATE_LABEL),
          })),
          refundPayoutOn: refund.refundPayoutOn,
          refundPaid: refund.refundPaid,
          delivery: publicDelivery(order.delivery),
          timeline: customerTimeline(order),
          nextAction: customerNextActionOf({
            code: order.code,
            status: order.status,
            isLeasing: order.isLeasing,
            items: order.items,
            totals,
            payPlan: leasing.payPlan,
            canChooseFulfilment: orderCanChooseFulfilment(order),
            batchEtaFrom: order.batch?.etaFrom,
            batchEtaTo: order.batch?.etaTo,
            readyStock: isReadyStockOrder(order),
            ordered: isOrdered(order),
            onTheWay: order.items.some((item) => isOnTheWay(order, item)),
          }),
          createdAt: order.createdAt.toISOString(),
          handedOverAt: toIso(order.handedOverAt),
          /** Жолоочид байгаа ширхэг, мөрийн id-аар. Хүргэлтийн үлдсэн ширхэг нь бэлдэгдэж байна. */
          withCourier: Object.fromEntries(order.items.flatMap((item) => (out.has(item.id) ? [[item.id, out.get(item.id)]] : []))),
        };
      }),
      meta: {
        total,
        page: q.page,
        pageSize: q.pageSize,
        pages: Math.ceil(total / q.pageSize),
        totalSpent:
          (spent._sum.paidAmount ?? 0) - (spent._sum.refundedAmount ?? 0),
        activeCount,
      },
    });
  }),
);
