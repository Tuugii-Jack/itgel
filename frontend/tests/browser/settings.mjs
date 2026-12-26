/** Нэвтрэх утас, зар, дэлгүүрийн нүүр, тохиргоо: `admin.mjs`-ийн хуурамч серверт нэмэгдэх замууд. Дүрэм нь backend/src/routes/admin-тай ижил. */
import { adminServer, day, LONG, picture } from "./admin.mjs";
import { settings } from "./shop.mjs";

export const PLACEHOLDER = "https://placehold.co/1200x400?text=Uploading";
export const DISTRICTS = ["Баянгол", "Сүхбаатар", "Чингэлтэй", "Хан-Уул", "Баянзүрх", "Сонгинохайрхан"];
const text = { address: "Улаанбаатар хот, ХУД, 5-р хороо, Дөмөг өргөө хотхоны 1 давхарт", facebookUrl: "facebook.com/itgelshop", workHours: "Мягмар – Бямба, 10:00–19:00" };
export const FULL = { ...settings, ...text, bankName: "Хаан банк", bankAccountNumber: "5000000000", bankAccountName: "Туршилтын нэр", paymentNote: "Гүйлгээний утга дээр кодоо бичнэ.", deliveryFees: Object.fromEntries(DISTRICTS.map((name) => [name, 0])), leasingSettlementAdminId: "l1" };

export const ad = (i, extra = {}) => ({ id: `ad${i}`, title: ["Өвлийн хямдрал", "Шинэ тавиур", "Хүүхдийн хувцас"][i % 3], imageUrl: picture, linkUrl: ["https://itgelshop.mn/#ready", "https://itgelshop.mn/order", null][i % 3], isActive: i % 3 < 2, sortOrder: i, createdAt: day(i), updatedAt: day(i), ...extra });
const person = (id, name, role, extra = {}) => ({ id, name, role, email: `${id}@example.test`, isActive: true, createdAt: day(90), lastLoginAt: day(0), hasLoginPhone: true, ...extra });
const log = (i, actor, action, entity, after) => ({ id: `log${i}`, actor, action, entity, entityId: `x${i}`, before: null, after, createdAt: day(i / 3) });

const NAMES = ["Хувцасны өлгүүр тавиур", "Итали хос ширээ", "Модон ор", "Хээтэй цагаан шкаф", "Сунадаг төмөр ор", "Үүдний гутлын шүүгээ"];
const CATS = [{ id: "home", name: "Гэр ахуй", isActive: true, sortOrder: 0, productCount: 3 }, { id: "bed", name: "Ор", isActive: true, sortOrder: 1, productCount: 3 }];
/** 0 — урьдчилсан, 1 — бэлэн, 3 — нуусан, 5 — хугацаа нь дууссан. */
export const goods = (i, extra = {}) => {
  const ready = i % 6 === 1 || i % 6 === 4, closed = i % 6 === 5;
  const name = `${NAMES[i % 6]}${i > 5 ? ` ${i}` : ""}`, price = [245000, 265000, 266000, 320000, 758000, 148500][i % 6];
  const round = { id: `r${i}`, productId: `p${i}`, roundNo: 1, name, description: "", categoryId: CATS[i % 2].id, category: CATS[i % 2], price, priceMax: i % 6 === 0 ? 300000 : price, sellPrice: price, costPrice: 0, profit: 0, marginPercent: 0, optionPrices: [], skuStocks: [], stock: ready ? 6 : 0, type: ready ? "ready" : "order", ownerKind: "SHOP", status: i % 6 === 3 ? "HIDDEN" : closed ? "CLOSED" : "ACTIVE", closeAt: ready ? null : closed ? day(2) : new Date(Date.now() + (2 + (i % 5)) * 86_400_000 + 3_600_000).toISOString(), leadMinDays: 7, leadMaxDays: 14, arriveFrom: day(-7), arriveTo: day(-14), images: [picture], options: [], sizes: [], colors: [], sizeChart: [], createdAt: day(i / 10), updatedAt: day(0), note: null, batchId: ready ? null : "b1", batch: ready ? null : { id: "b1", name: "12-р сарын 3-р ачаа", stage: "IN_TRANSIT", stageLabel: "Зам дээр" }, customerCount: i % 6 === 3 ? 0 : 12, orderedQty: i % 6 === 3 ? 0 : 15, deletedAt: null, ...extra };
  return { id: `p${i}`, name, description: "", categoryId: round.categoryId, category: round.category, images: [picture], options: [], sizes: [], colors: [], sizeChart: [], rounds: [round], roundCount: 1, ownerKind: "SHOP", currentRound: round, createdAt: day(i / 10), updatedAt: day(0), deletedAt: null };
};

/** `server.net`: "ok" | "lost" (хийгдсэн, хариу нь тасарсан) | "offline" (огт хүрээгүй). `server.fail` — сервер татгалзана. */
const tally = (sent, failed = 0, unknown = 0) => ({ sent, spent: sent * 70, failed, unknown });
export function settingsServer({ role = "ADMIN", products = 6, long = false } = {}) {
  const server = adminServer({ role });
  const inner = server.api, full = role === "ADMIN" || role === "OWNER";
  Object.assign(server, {
    net: "ok", slow: {}, settings: structuredClone(FULL), phones: ["99000001", "88000002"], codes: [], logouts: 0, revoked: [],
    usage: { priceEach: 70, lowBalance: false, months: [{ month: "2026-12", total: tally(142, 3, 2), login: tally(100, 1, 2), arrival: tally(42, 2, 0) }, { month: "2026-11", total: tally(0), login: tally(0), arrival: tally(0) }] }, uploads: 0, categories: CATS,
    ads: [0, 1, 2].map((i) => ad(i)), products: Array.from({ length: products }, (_, i) => goods(i)),
    operators: [{ id: "l1", name: "Л. Админ", email: "l1@example.test", isActive: true }, { id: "l2", name: "Н. Лизинг", email: "l2@example.test", isActive: true }],
    staff: [person(role, "Т. Админ", role), person("s1", "С. Туслах", "STAFF"), person("l1", "Л. Админ", "LEASING", { lastLoginAt: null }), person("s2", "Б. Хуучин", "STAFF", { isActive: false, hasLoginPhone: false })],
    logs: [log(0, "admin:s1", "HANDOVER", "Order", { code: "PH-8V3CRT" }), log(1, `admin:${role}`, "UPDATE", "Setting", { storeName: "Итгэл" }), log(2, "system", "AUTO_CLOSE", "ProductRound", null), log(3, "customer:c1", "CREATE", "Order", { code: "PH-2T8GVN" })],
  });
  if (long) {
    Object.assign(server.settings, { storeName: LONG.name, address: LONG.batch.repeat(3), workHours: LONG.name, facebookUrl: `https://facebook.com/${LONG.name}`, bankAccountName: LONG.name, bankName: LONG.name, deliveryFees: { [LONG.name.slice(0, 60)]: 0, "Хан-Уул": 0 } });
    server.ads[0] = ad(0, { title: LONG.product, linkUrl: `https://example.test/${LONG.name}` });
    server.staff[1].name = LONG.name; server.staff[1].email = `${"a".repeat(90)}@example.test`; server.operators[0].name = LONG.name;
    server.logs[0].after.code = LONG.name;
    for (const product of server.products) { product.name = LONG.product; product.rounds[0].batch &&= { ...product.rounds[0].batch, name: LONG.batch }; }
    server.categories = [{ ...CATS[0], name: LONG.batch }, CATS[1]];
  }
  const refuse = (status, message) => ({ status, body: { error: { code: status === 404 ? "NOT_FOUND" : "CONFLICT", message } } });
  const write = (reply) => {
    if (server.net === "offline") return { drop: true };
    const result = server.fail ?? reply();
    return { delay: server.delay, ...(server.net === "lost" ? { drop: true } : result) };
  };
  const read = (path, data, meta) => ({ delay: server.slow[path] ?? server.delay, body: { data: structuredClone(data), meta } });
  const badLink = (link) => { try { return link != null && !new URL(link); } catch { return true; } };

  server.api = (request) => {
    const { method, path, query, body } = request;
    const get = method === "GET";
    if (path === "/admin/auth/me") return { body: { data: { id: role, name: "Т. Админ", email: "admin@example.test", role, hasLoginPhone: true, loginPhones: [...server.phones], destinations: role === "LEASING" ? ["leasing"] : ["shop"] } } };
    if (path === "/admin/auth/login-phone/otp") return write(() => {
      if (server.phones.includes(body.phone)) return refuse(409, "Энэ дугаар аль хэдийн холбогдсон.");
      server.codes.push(body);
      return { body: { data: { phone: body.phone, expiresInSec: 300, resendAfterSec: 60, smsStatus: "queued" } } };
    });
    if (path === "/admin/auth/login-phone/verify") return write(() => {
      if (body.code !== "123456") return refuse(400, "Код буруу байна.");
      if (body.adminId) return { body: { data: { id: body.adminId, hasLoginPhone: true, loginPhones: [body.phone] } } };
      server.phones.push(body.phone);
      return { body: { data: { id: role, hasLoginPhone: true, loginPhones: [...server.phones] } } };
    });
    if (path === "/admin/auth/logout") return write(() => { server.logouts += 1; return { body: { data: { ok: true } } }; });
    if (path === "/auth/methods") return { body: { data: { customer: "code", codeFallback: false, operatorFee: 150 } } };
    if (path === "/leasing/settings") return { body: { data: { feeTiers: [{ minAmount: 0, ratePercent: 10 }], suggestedFeeTiers: [], payGaps: [5, 8, 8], choiceHint: "", termsTitle: "Нөхцөл", termsBody: "", smsDueToday: "", smsOverdue: "", smsArrivedUnpaid: "", bankName: "", bankAccountNumber: "", bankAccountName: "", paymentNote: "", publicName: "Итгэл лизинг", contactPhone: "", chatUrl: "", settlementAdmin: null } } };
    if (!full && /^\/admin\/(ads|staff|settings|categories|products|archive|leasing-settlements)/.test(path)) return { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };

    if (path === "/admin/settings" && get) return read(path, server.settings);
    if (path === "/admin/settings") return write(() => {
      Object.assign(server.settings, structuredClone(body), body.deliveryFees && { deliveryFees: Object.fromEntries(Object.keys(body.deliveryFees).map((name) => [name, 0])) });
      return { body: { data: structuredClone(server.settings) } };
    });
    if (path === "/admin/settings/audit") return read(path, server.logs);
    if (path === "/admin/settings/sms-usage") return read(path, server.usage);
    if (path === "/admin/settings/sms-delivery-check") return write(() => ({ body: { data: { checked: 12, delivered: 9 } } }));
    if (path === "/admin/leasing-settlements/operators") return read(path, server.operators);
    if (path === "/admin/staff" && get) return read(path, server.staff);
    if (path === "/admin/staff") return write(() => {
      if (server.staff.some((row) => row.email === body.email)) return refuse(409, "Энэ и-мэйлээр админ бүртгэл байна.");
      const row = person(`n${server.staff.length}`, body.name, body.role, { email: body.email, hasLoginPhone: false, lastLoginAt: null });
      server.staff.push(row);
      return { status: 201, body: { data: row } };
    });
    const out = /^\/admin\/staff\/(\w+)\/revoke-sessions$/.exec(path);
    if (out) return role === "OWNER" ? write(() => { server.revoked.push(out[1]); return { body: { data: { ok: true } } }; }) : { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };
    const worker = server.staff.find((row) => path === `/admin/staff/${row.id}`);
    if (worker) return write(() => { Object.assign(worker, body); return { body: { data: { ...worker } } }; });

    if (path === "/admin/ads" && get) return read(path, [...server.ads].sort((a, b) => a.sortOrder - b.sortOrder));
    if (path === "/admin/ads") return write(() => {
      if (badLink(body.linkUrl)) return refuse(400, "Оруулсан утга буруу байна.");
      const row = ad(server.ads.length + 100, { title: "", linkUrl: null, isActive: true, ...body });
      server.ads.push(row);
      return { status: 201, body: { data: { ...row } } };
    });
    const banner = /^\/admin\/ads\/(\w+)(\/image\/upload)?$/.exec(path);
    if (banner) return write(() => {
      const row = server.ads.find((entry) => entry.id === banner[1]);
      if (!row) return refuse(404, "Зар олдсонгүй.");
      if (banner[2]) { server.uploads += 1; return { body: { data: { publicUrl: `${picture}#${server.uploads}`, key: `k${server.uploads}` } } }; }
      if (method === "DELETE") { server.ads = server.ads.filter((entry) => entry !== row); return { body: { data: { id: row.id } } }; }
      if (badLink(body.linkUrl)) return refuse(400, "Оруулсан утга буруу байна.");
      Object.assign(row, body);
      return { body: { data: { ...row } } };
    });

    if (path === "/admin/categories" && get) return read(path, server.categories);
    if (path === "/admin/products" && get) {
      const q = (new URLSearchParams(query).get("q") ?? "").toLowerCase();
      const found = server.products.filter((product) => product.name.toLowerCase().includes(q));
      return { ...read(path, found.slice(0, 100), { total: found.length, page: 1, pageSize: 100, pages: Math.ceil(found.length / 100) }), delay: server.slow[q] ?? server.delay };
    }
    const at = /^\/admin\/rounds\/(\w+)(\/orders)?$/.exec(path);
    const round = at && server.products.flatMap((product) => product.rounds).find((entry) => entry.id === at[1]);
    if (round && at[2]) return { delay: server.delay, body: { data: { round: { ...round, closed: false, daysOpen: 2, daysSinceClose: null }, summary: { customerCount: 0, qty: 0, revenue: 0, cancelledCount: 0, byVariant: [], byKind: [] }, orders: [] } } };
    if (round && method === "PATCH") return write(() => { Object.assign(round, body); return { body: { data: { ...round } } }; });
    return inner(request);
  };
  return server;
}
