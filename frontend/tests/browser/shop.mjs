/** Хөтчийн тестийн дэлгүүр: ганц хэрэглэгч, хоёр бараа, админ. Бүх утга зохиомол. */
export const COAT = "c000000000000000000000001";
export const CUP = "c000000000000000000000002";
const stamp = () => `${Date.now() + 9_000_000}.test`;

const base = {
  roundNo: 1, description: "Тайлбар", categoryId: "cat", category: { id: "cat", name: "Гэр ахуй" }, optionPrices: [], skuStocks: [],
  leadMinDays: 0, leadMaxDays: 0, arriveFrom: "", arriveTo: "", images: [], options: [], sizes: [], colors: [], sizeChart: [],
  ownerKind: "SHOP", createdAt: "2026-12-01T00:00:00.000Z",
};
export const products = [
  { ...base, id: COAT, productId: "a", name: "Хувцасны өлгүүр", type: "order", status: "ACTIVE", price: 285000, priceMax: 285000, stock: 0, closeAt: "2099-01-01T00:00:00.000Z" },
  { ...base, id: CUP, productId: "b", name: "Аяга", type: "ready", status: "ACTIVE", price: 25000, priceMax: 25000, stock: 4, closeAt: null, arriveFrom: "2026-12-01T00:00:00.000Z", arriveTo: "2026-12-01T00:00:00.000Z" },
];
const list = (rows) => ({ data: rows, meta: { total: rows.length, page: 1, pageSize: 20, pages: 1 } });
export const store = {
  storeName: "Итгэл", phone: "70000000", address: "Туршилтын хаяг", workHours: "10:00–19:00", facebookUrl: "", deliveryDistricts: ["Хан-Уул"],
  deliveryFees: [], bank: null, leasingBank: null, qpay: { enabled: true, ready: true }, leasingQpay: { enabled: false, ready: false },
  unpaidCancelHours: 12, storageFreeDays: 7, storageFeePerDay: 1000, leasingContact: null,
  leasing: { feeTiers: [{ minAmount: 0, ratePercent: 10 }], payGaps: [5, 8, 8], choiceHint: "", termsTitle: "", termsBody: "" },
};
const me = {
  id: "customer", email: null, phone: "99000000", name: "Болор", emailVerified: false, createdAt: "2026-12-01T00:00:00.000Z",
  address: { district: null, khoroo: null, addressText: null }, notifications: { payment: true, arrival: true, promo: false },
  bank: { name: "", accountNumber: "", accountName: "", defaultPayout: false }, workspace: null,
};
export const settings = {
  id: 1, storeName: "Итгэл", phone: "70000000", address: "Туршилтын хаяг", workHours: "10:00–19:00", facebookUrl: "", defaultLeadMinDays: 7,
  defaultLeadMaxDays: 14, smsOnArrival: false, autoCloseOnDeadline: true, deliveryFees: { "Хан-Уул": 0 }, deliveryDailyLimit: 20, bankName: "",
  bankAccountNumber: "", bankAccountName: "", paymentNote: "", unpaidCancelHours: 12, storageFreeDays: 7, storageFeePerDay: 1000,
  leasingFeeTiers: [], leasingChoiceHint: "", leasingTermsTitle: "", leasingTermsBody: "", leasingPayGaps: [5, 8, 8], leasingSmsDueToday: "",
  leasingSmsOverdue: "", leasingSmsArrivedUnpaid: "", leasingSettlementAdminId: null, updatedAt: "2026-12-01T00:00:00.000Z",
};

const stages = (at) => ["Захиалсан", "Баталгаажсан", "Замд", "Ирсэн", "Олгосон"].map((label, i) => (
  { key: ["placed", "confirmed", "transit", "arrived", "handed"][i], label, reached: i <= at, current: i === at }));
export const myOrder = (code, at = 1) => ({
  code, status: "CONFIRMED", statusLabel: "Баталгаажсан", subtotal: 285000, deliveryFee: 0, storageFee: 0, cargoFee: 0, paidAmount: 285000,
  refundedAmount: 0, dueAmount: 0, paymentState: "PAID", isLeasing: false, leasingFee: 0, itemCount: 1, items: [], timeline: [], payPlan: null,
  canChooseFulfilment: false, fulfilment: null, delivery: null, contact: null, createdAt: "2026-12-20T04:00:00.000Z", splitOrders: [],
  nextAction: { key: "wait", title: "Одоо юу хийх вэ?", detail: "Бэлтгэж байна.", cta: null, nextPayAmount: null, nextPayAt: null, etaFrom: null, etaTo: null, pickupQr: null, progress: stages(at) },
});
export const adminOrder = {
  id: "order1", code: "PH-ADM111", status: "NEW", statusLabel: "Шинэ", customer: { id: "c", name: "Туршилт", phone: "99000000", email: null }, items: [],
  subtotal: 240000, deliveryFee: 0, storageFee: 0, cargoFee: 0, cargoPayMethod: null, paidAmount: 0, refundedAmount: 0, dueAmount: 240000, total: 240000,
  netPaid: 0, paymentState: "UNPAID", paymentStateLabel: "Төлөгдөөгүй", payeeKind: "SHOP", writtenOffAmount: 0, debtClosedAt: null, isResale: false,
  isLeasing: false, leasingFee: 0, leasingFeePaid: false, payPlan: null, paymentClaimedAt: null, qpayInvoiceId: "INV", qpayInvoiceAt: null, fulfilment: null,
  note: null, batch: null, delivery: null, timeline: [], payments: [], createdAt: "2026-12-20T04:00:00.000Z",
};

export const SHOPPER = { "itgel.customer.session": stamp() };
export const ADMIN = { storage: { "itgel.admin.session": stamp() }, cookies: { itgel_admin_session: "1" } };
export const cartOf = (...items) => ({
  "itgel.cart.v2": JSON.stringify(items.map((p) => ({
    productId: p.id, name: p.name, price: p.price, image: null, type: p.type, selections: {}, size: null, color: null, qty: 1, arriveFrom: p.arriveFrom, arriveTo: p.arriveTo, stock: p.stock, ownerKind: "SHOP",
  }))),
});

/** `routes["POST /orders"] = () => ({ status, body, delay })` — үлдсэн нь энгийн, амжилттай хариу. */
export function shopApi(routes = {}) {
  const defaults = {
    "GET /me": () => ({ body: { data: me } }),
    "GET /me/orders": () => ({ body: { data: [myOrder("PH-AAA111", 2), myOrder("PH-BBB222", 1)], meta: { totals: {} } } }),
    "GET /store": () => ({ body: { data: store } }),
    "GET /home": () => ({ body: { data: { store, categories: [{ id: "cat", name: "Гэр ахуй", sortOrder: 0, productCount: 2 }], ads: [], order: list([products[0]]), ready: list([products[1]]) } } }),
    "GET /categories": () => ({ body: { data: [{ id: "cat", name: "Гэр ахуй", sortOrder: 0, productCount: 2 }] } }),
    "GET /products": () => ({ body: list(products) }),
    "GET /admin/auth/me": () => ({ body: { data: { id: "admin", name: "Туршилт Админ", email: "admin@example.test", role: "ADMIN", hasLoginPhone: true, loginPhones: ["99000001"], destinations: ["shop"] } } }),
    "GET /admin/settings": () => ({ body: { data: settings } }),
    "GET /admin/orders/order1": () => ({ body: { data: adminOrder } }),
    "GET /admin/orders/order1/payments": () => ({ body: { data: { payments: [], paymentState: "UNPAID", paymentStateLabel: "Төлөгдөөгүй", maxRefundable: 0, totals: { subtotal: 240000, deliveryFee: 0, storageFee: 0, cargoFee: 0, leasingFee: 0, total: 240000, paidAmount: 0, refundedAmount: 0, netPaid: 0, writtenOffAmount: 0, dueAmount: 240000 } } } }),
    "GET /admin/orders/order1/qpay": () => ({ body: { data: { enabled: true, ready: true, account: "shop", invoiceId: "INV", invoiceAt: null, dueAmount: 240000, paidAmount: 0, orderCode: adminOrder.code } } }),
    "GET /admin/orders/order1/qpay/payments": () => ({ body: { data: { rows: [{ paymentId: "PAY-1", status: "PAID", amount: 240000, wallet: "Khan", date: "2026-12-20" }] } } }),
  };
  return ({ method, path, body }) => {
    const product = method === "GET" && products.find((p) => path === `/products/${p.id}`);
    if (product) return { body: { data: product } };
    return (routes[`${method} ${path}`] ?? defaults[`${method} ${path}`] ?? (() => ({ body: { data: [] } })))(body);
  };
}
