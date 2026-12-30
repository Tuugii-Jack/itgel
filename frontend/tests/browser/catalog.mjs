/** Бараа, гаргалт, ангилал: `admin.mjs`-ийн хуурамч серверт нэмэгдэх замууд. Дүрэм нь backend/src/routes/admin/{products,rounds,categories}.ts-тэй ижил. */
import { adminServer, LONG, picture } from "./admin.mjs";

const HOUR = 3_600_000;
/** backend/src/lib/alphabet.ts */
const byName = (a, b) => a.name.localeCompare(b.name, "mn", { numeric: true });
export const hours = (n) => new Date(Date.now() + n * HOUR).toISOString();
export const days = (n) => hours(n * 24 + 0.5);
/** Улаанбаатарын өдөр, `ahead` хоногийн дараа: «2026-12-31». */
export const ubDate = (ahead) => new Date(Date.now() + (8 + ahead * 24) * HOUR).toISOString().slice(0, 10);

const CATEGORIES = ["Гэр ахуйн тавилга", "Цахилгаан бараа", "Хүүхдийн хувцас", "Улирлын бараа"].map((name, i) => ({ id: `cat${i}`, name, isActive: i !== 3, sortOrder: i, createdAt: "2026-12-01T00:00:00.000Z" }));
export const SIZE = { name: "Урт", values: ["120 см", "160 см", "200 см"] };
export const COLOR = { name: "Өнгө", values: ["Хар", "Цагаан"] };
const PRESETS = ["Хэмжээ", "Өнгө", "Код", "Багтаамж", "Материал", "Загвар", "Амт"];
export const combos = (options) => options.reduce((all, option) => all.flatMap((row) => option.values.map((value) => ({ ...row, [option.name]: value }))), [{}]);
const price = (selections, sellPrice) => ({ kind: "", value: "", selections, price: sellPrice, sellPrice, costPrice: 0 });

/** Гаргалт. `price` нь дэлгүүрийн үнэ: сонголтын хамгийн бага. */
export const round = (id, roundNo, extra = {}) => {
  const closeAt = extra.closeAt ?? null;
  const base = { id, roundNo, status: "ACTIVE", closeAt, type: closeAt ? "order" : "ready", sellPrice: 285000, costPrice: 0, stock: 0, reserved: 0, optionPrices: [], skuStocks: [], note: null, batchId: null, batch: null, customerCount: 0, orderedQty: 0, leadMinDays: 0, leadMaxDays: 0, createdAt: "2026-12-10T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z", deletedAt: null, ownerKind: "SHOP", ...extra };
  const prices = base.optionPrices.map((row) => row.sellPrice);
  return { ...base, price: prices.length ? Math.min(...prices) : base.sellPrice, priceMax: prices.length ? Math.max(...prices) : base.sellPrice, available: base.stock - base.reserved };
};
const product = (id, name, category, images, options, rounds, extra = {}) => ({ id, name, description: "Металл хүрээтэй, модон тавиуртай.", categoryId: `cat${category}`, images: Array.from({ length: images }, (_, i) => `${picture}#${id}-${i}`), options, sizeChart: [], rounds, ownerKind: "SHOP", createdAt: "2026-12-01T00:00:00.000Z", updatedAt: "2026-12-10T00:00:00.000Z", deletedAt: null, ...extra });

const FEW = () => [
  product("p1", "Хувцасны өлгүүр тавиур", 0, 5, [SIZE, COLOR], [
    round("r1", 4, { closeAt: days(7), customerCount: 12, orderedQty: 14, optionPrices: combos([SIZE, COLOR]).map((row) => price(row, { "120 см": 245000, "160 см": 285000, "200 см": 335000 }[row.Урт])), batchId: "b1", batch: { id: "b1", name: "12-р сарын 3-р ачаа", stage: "IN_TRANSIT", stageLabel: "Зам дээр" } }),
    round("r1old", 3, { closeAt: days(-20), status: "ARCHIVED", customerCount: 9, orderedQty: 9 }),
  ]),
  product("p2", "Ус буцалгагч", 1, 4, [COLOR], [round("r2", 6, { closeAt: hours(6.5), sellPrice: 299000, customerCount: 15, orderedQty: 19, optionPrices: combos([COLOR]).map((row) => price(row, 299000)) })]),
  product("p3", "Сунадаг төмөр ор", 0, 6, [], [round("r3", 2, { sellPrice: 758000, stock: 2, reserved: 1, customerCount: 5, orderedQty: 5 })]),
  product("p4", "Итали хос ширээ", 0, 7, [], [round("r4", 1, { sellPrice: 265000, stock: 6, customerCount: 11, orderedQty: 11 })]),
  product("p5", "Охидын ягаан куртик", 2, 2, [{ name: "Хэмжээ", values: ["100", "110", "120", "130", "140"] }], []),
  product("p6", "Модон ор", 0, 3, [], [round("r6", 3, { closeAt: days(-2), status: "CLOSED", sellPrice: 266000, customerCount: 14, orderedQty: 14, batchId: "b9", batch: { id: "b9", name: "11-р сарын 1-р ачаа", stage: "DONE", stageLabel: "Дууссан" } })]),
  product("p7", "Хээтэй цагаан шкаф", 0, 3, [COLOR], [round("r7", 2, { sellPrice: 320000, stock: 7, skuStocks: combos([COLOR]).map((selections, i) => ({ selections, stock: 4 - i })) }), round("r7old", 1, { status: "SOLD_OUT", sellPrice: 320000, orderedQty: 4, customerCount: 4 })]),
];
const many = (n) => Array.from({ length: n }, (_, i) => product(`x${i}`, `Бараа ${String(i + 1).padStart(3, "0")}`, i % 3, 1 + (i % 4), i % 2 ? [COLOR] : [], [round(`xr${i}`, 1, i % 5 === 4 ? { stock: i % 9, sellPrice: 25000 } : { closeAt: days(1 + (i % 12)), customerCount: i % 7, orderedQty: i % 7 })]));

/**
 * `net`: "ok" | "lost" (хийгдсэн ч хариу нь тасарна) | "offline" (огт хүрээгүй): зөвхөн бичих хүсэлтэд.
 * `uploads(n)` — n дэх зургийн хариу: null бол амжилттай, эсвэл { drop }, { status, body }.
 */
export function catalogServer({ role = "ADMIN", count = 0, long = false, products = count ? many(count) : FEW() } = {}) {
  return adminServer({ role, more: (server, { full, refuse }) => {
    Object.assign(server, { products, categories: CATEGORIES.map((row) => ({ ...row })), net: "ok", uploads: () => null, uploaded: 0, slow: {}, nextId: 0, types: [] });
    if (long) {
      products.forEach((row) => { row.name = LONG.product; row.options = row.options.map((option) => ({ name: LONG.name.slice(0, 40), values: option.values.map((_, i) => `${LONG.name.slice(0, 36)}${i}`) })); row.rounds.forEach((r) => { r.optionPrices = []; r.skuStocks = []; if (r.batch) r.batch = { ...r.batch, name: LONG.batch }; }); });
      server.categories.forEach((row) => { row.name = LONG.name; });
    }
    const fail = (status, code, message, details) => ({ status, body: { error: { code, message, details } } });
    const write = (reply) => {
      if (server.net === "offline") return { delay: server.delay, drop: true };
      if (server.fail) return { delay: server.delay, ...server.fail };
      const done = reply();
      return { delay: server.delay, ...(server.net === "lost" ? { drop: true } : done) };
    };
    const live = () => server.products.filter((row) => !row.deletedAt);
    const category = (id) => { const row = server.categories.find((entry) => entry.id === id); return row && { id: row.id, name: row.name }; };
    const compat = (options) => ({ sizes: options.find((o) => o.name === "Хэмжээ")?.values ?? [], colors: options.find((o) => o.name === "Өнгө")?.values ?? [] });
    const roundView = (row, own) => ({ ...own, productId: row.id, name: row.name, description: row.description, categoryId: row.categoryId, category: category(row.categoryId), images: row.images, options: row.options, ...compat(row.options), sizeChart: row.sizeChart, arriveFrom: own.closeAt ? "" : hours(24), arriveTo: own.closeAt ? "" : hours(24), profit: own.sellPrice, marginPercent: 100 });
    const view = (row, templates) => {
      const rounds = templates ? [] : row.rounds.map((own) => roundView(row, own));
      return { ...row, category: category(row.categoryId), ...compat(row.options), rounds, roundCount: row.rounds.length, currentRound: rounds.find((r) => r.status === "ACTIVE") ?? rounds[0] ?? null };
    };
    const applyRound = (own, body) => {
      const patch = Object.fromEntries(["sellPrice", "costPrice", "stock", "closeAt", "startAt", "showBeforeStart", "status", "note", "batchId"].filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
      if (body.skuStocks) Object.assign(patch, { skuStocks: body.skuStocks, ...(body.skuStocks.length && { stock: body.skuStocks.reduce((sum, row) => sum + row.stock, 0) }) });
      if (body.optionPrices) patch.optionPrices = body.optionPrices.map((row) => price(row.selections, row.sellPrice));
      if (patch.batchId !== undefined) patch.batch = patch.batchId ? { id: patch.batchId, name: "12-р сарын 3-р ачаа", stage: "IN_TRANSIT", stageLabel: "Зам дээр" } : null;
      return round(own.id, own.roundNo, { ...own, ...patch });
    };
    /** Утгын зураг (backend/src/modules/catalog/optionImages.ts): ирээгүй бол өмнөх нь үлдэнэ, хасагдсан зураг руу заахгүй. */
    const linked = (options, { images }, before = options) => options.map(({ images: given, ...option }) => {
      const links = Object.entries(given ?? before.find((row) => row.name === option.name)?.images ?? {}).filter(([value, url]) => option.values.includes(value) && images.includes(url));
      return links.length > 0 ? { ...option, images: Object.fromEntries(links) } : option;
    });
    const template = (body) => Object.fromEntries(["name", "description", "categoryId", "images", "options", "combos", "sizeChart"].filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));

    return ({ method, path, query: raw, body }) => {
      const query = new URLSearchParams(raw);
      /* Төрлийн бэлэн жагсаалт (backend/src/modules/catalog/optionTypes.ts): үндсэн нэрс, араас нь админы нэмсэн; ижил нэр нэг л удаа. */
      if (path === "/admin/option-types" && method === "GET") return { delay: server.delay, ...(server.typesFail ?? { body: { data: [...PRESETS.map((name) => ({ id: null, name })), ...server.types] } }) };
      if (path.startsWith("/admin/option-types")) return write(() => {
        if (role !== "ADMIN") return fail(403, "FORBIDDEN", "Төрлийн жагсаалтыг зөвхөн үндсэн ADMIN өөрчилнө.");
        if (method === "DELETE") { server.types = server.types.filter((row) => row.id !== path.split("/").at(-1)); return { body: { data: { id: path.split("/").at(-1) } } }; }
        const name = body.name.replace(/\s+/g, " ").trim(), same = (row) => row.name.toLowerCase() === name.toLowerCase(), old = [...PRESETS.map((preset) => ({ id: null, name: preset })), ...server.types].find(same);
        if (old) return { body: { data: old } };
        const made = { id: `type${++server.nextId}`, name };
        server.types.push(made);
        return { status: 201, body: { data: made } };
      });
      if (!full && /^\/admin\/categories/.test(path)) return fail(403, "FORBIDDEN", "Хандах эрхгүй.");
      if (path === "/admin/categories" && method === "GET") return { delay: server.delay, body: { data: [...server.categories].sort(byName).map((row) => ({ ...row, productCount: live().filter((p) => p.categoryId === row.id).length })) } };
      if (path === "/admin/categories") return write(() => { const made = { id: `new${++server.nextId}`, name: body.name, isActive: true, sortOrder: body.sortOrder ?? 0, createdAt: hours(0) }; server.categories.push(made); return { status: 201, body: { data: made } }; });
      const cat = /^\/admin\/categories\/(\w+)$/.exec(path);
      if (cat) return write(() => {
        const found = server.categories.find((row) => row.id === cat[1]);
        if (!found) return fail(404, "NOT_FOUND", "Ангилал олдсонгүй.");
        const used = live().filter((row) => row.categoryId === found.id).length;
        if (method === "DELETE" && used > 0) return refuse(409, `Энэ ангилалд ${used} бараа байна. Эхлээд барааг өөр ангилалд шилжүүлнэ үү.`);
        if (method === "DELETE") server.categories = server.categories.filter((row) => row !== found); else Object.assign(found, body);
        return { body: { data: found } };
      });

      if (path === "/admin/products" && method === "GET") {
        const q = (query.get("q") ?? "").toLowerCase(), type = query.get("type"), templates = query.get("view") === "templates";
        const rows = live().filter((row) => (!q || row.name.toLowerCase().includes(q)) && (!query.get("category") || row.categoryId === query.get("category")) && (!type || row.rounds.some((r) => (r.closeAt !== null) === (type === "order"))));
        if (query.get("sort") === "name") rows.sort(byName);
        const page = Number(query.get("page") ?? 1), pageSize = Number(query.get("pageSize") ?? 20);
        const wait = server.slow[query.get("q") ?? ""] ?? server.slow[query.get("category") ?? ""] ?? server.delay;
        return { delay: wait, body: { data: rows.slice((page - 1) * pageSize, page * pageSize).map((row) => view(row, templates)), meta: { total: rows.length, page, pageSize, pages: Math.ceil(rows.length / pageSize) } } };
      }
      if (path === "/admin/products/bulk-delete") return write(() => { const gone = live().filter((row) => body.ids.includes(row.id)); gone.forEach((row) => { row.deletedAt = hours(0); }); return { body: { data: { deleted: gone.length } } }; });
      if (path === "/admin/products") return write(() => {
        const made = { ...product(`made${++server.nextId}`, "", 0, 0, [], []), sizeChart: [], ...template(body), createdAt: hours(0), updatedAt: hours(0) };
        server.products.unshift(made);
        return { status: 201, body: { data: view(made) } };
      });
      const at = /^\/admin\/products\/(\w+)(\/.*)?$/.exec(path);
      if (at) {
        const row = live().find((entry) => entry.id === at[1]), rest = at[2] ?? "";
        if (!row) return fail(404, "NOT_FOUND", "Бараа олдсонгүй.");
        if (method === "GET") return { delay: server.slow[row.id] ?? server.delay, body: { data: view(row) } };
        if (rest === "/images/upload") {
          const n = ++server.uploaded, bad = server.uploads(n);
          if (bad) return { delay: server.delay, ...bad };
          return write(() => ({ body: { data: { publicUrl: `${picture}#up${n}`, key: `up${n}` } } }));
        }
        if (rest === "/images") return write(() => { row.images = body.images; row.options = linked(row.options, row); return { body: { data: { images: body.images } } }; });
        if (rest === "/rounds") return write(() => { row.rounds.unshift(applyRound(round(`made${++server.nextId}`, (row.rounds[0]?.roundNo ?? 0) + 1), { ...body, status: body.status ?? "DRAFT" })); return { status: 201, body: { data: view(row) } }; });
        return write(() => { const before = row.options; Object.assign(row, template(body)); row.options = linked(row.options, row, before); return { body: { data: view(row) } }; });
      }
      // backend/src/modules/catalog/roundStart.ts `startRounds`: бүгд, эсвэл аль нь ч үгүй.
      if (path === "/admin/rounds/start") return write(() => {
        const rows = live().flatMap((row) => row.rounds.filter((r) => body.ids.includes(r.id)).map((r) => ({ row, r })));
        const stop = (bad, code, text) => fail(409, "CONFLICT", `${bad.map(({ row }) => `«${row.name}»`).join(", ")}: ${text}`, { code, ids: bad.map(({ r }) => r.id) });
        const shut = rows.filter(({ r }) => Date.parse(r.closeAt) <= Date.now()), late = rows.filter(({ r }) => body.startAt && body.startAt >= r.closeAt), taken = rows.filter(({ r }) => body.startAt && (r.orderedQty > 0 || r.unpaidQty > 0 || server.sold?.includes(r.id)));
        if (shut.length) return stop(shut, "ROUND_CLOSED", "захиалга нь хаагдсан.");
        if (late.length) return stop(late, "START_AFTER_CLOSE", "эхлэх цаг хаагдах цагаас өмнө байх ёстой.");
        if (taken.length) return stop(taken, "ROUND_HAS_ORDERS", "захиалга орсон тул эхлэлийг нь хойшлуулахгүй.");
        const published = rows.filter(({ r }) => r.status !== "ACTIVE").length;
        for (const { row, r } of rows) row.rounds = row.rounds.map((old) => (old === r ? applyRound(r, { status: "ACTIVE", startAt: body.startAt, ...(body.showBeforeStart !== undefined && { showBeforeStart: body.showBeforeStart }) }) : old));
        return { body: { data: { rounds: rows.length, published } } };
      });
      const own = /^\/admin\/rounds\/(\w+)(\/orders)?$/.exec(path);
      if (own) {
        const row = live().find((entry) => entry.rounds.some((r) => r.id === own[1])), found = row?.rounds.find((r) => r.id === own[1]);
        if (!found) return fail(404, "NOT_FOUND", "Тойрог олдсонгүй.");
        if (own[2]) return { delay: server.delay, body: { data: { round: { id: found.id, roundNo: found.roundNo, productId: row.id, name: row.name, sellPrice: found.sellPrice, costPrice: 0, status: found.status, closeAt: found.closeAt, createdAt: found.createdAt, closed: found.status === "CLOSED", daysOpen: 7, daysSinceClose: null }, summary: { customerCount: 1, orderCount: 1, qty: 2, revenue: 570000, profit: 0, unpaidCount: 0, cancelledCount: 0, byStatus: { NEW: 1 }, byVariant: [{ selections: {}, size: null, color: null, qty: 2 }], byKind: [] }, orders: [{ orderId: "o2", code: "PH-002ABC", status: "CONFIRMED", statusLabel: "Баталгаажсан", paymentState: "PAID", dueAmount: 0, paymentClaimedAt: null, createdAt: hours(-30), customer: { id: "c2", name: "Д. Номин", phone: "99100002", email: null }, selections: {}, size: null, color: null, qty: 2, unitPrice: 285000, total: 570000, cancelled: false, cancelReason: null }] } } };
        if (method === "GET") return { delay: server.delay, body: { data: roundView(row, found) } };
        return write(() => {
          if (method === "DELETE") {
            if (found.orderedQty > 0) return refuse(409, `Энэ тойрогт ${found.orderedQty} захиалгын мөр холбогдсон тул устгах боломжгүй. Оронд нь төлвийг «Архивласан» болгоно уу.`);
            row.rounds = row.rounds.filter((r) => r !== found);
            return { body: { data: { id: found.id } } };
          }
          const closeAt = body.closeAt === undefined ? found.closeAt : body.closeAt;
          if ((body.status ?? found.status) === "ACTIVE" && closeAt !== null && Date.parse(closeAt) <= Date.now()) return refuse(409, "Хаагдах хугацаа нь өнгөрсөн тойргийг дахин нээх боломжгүй. Шинэ огноо тавих, эсвэл «Дахин гаргах»-аар шинэ гаргалт үүсгэнэ үү.");
          if (body.batchId && body.batchId !== "b1") return fail(400, "BAD_REQUEST", "Багц олдсонгүй, эсвэл захиалга авах шатнаас гарсан.");
          // backend/src/lib/skuStock.ts `keepSoldStock`.
          if (body.seen) {
            const key = (selections) => JSON.stringify(Object.entries(selections).sort()), changed = [];
            const settle = (label, now, was, next) => { if (now === undefined || was === undefined || now === was || next === now) return next; if (next !== was) changed.push(`${label && `«${label}» `}одоо ${now} ш`); return now; };
            const of = (rows, selections) => rows.find((row) => key(row.selections) === key(selections))?.stock;
            body = { ...body, stock: body.skuStocks.length ? body.stock : settle("", found.stock, body.seen.stock, body.stock), skuStocks: body.skuStocks.map((row) => ({ ...row, stock: settle(Object.values(row.selections).join(", "), of(found.skuStocks, row.selections), of(body.seen.skuStocks, row.selections), row.stock) })) };
            for (const row of found.skuStocks) if (row.stock > 0 && of(body.skuStocks, row.selections) === undefined && of(body.seen.skuStocks, row.selections) === undefined) changed.push(`«${Object.values(row.selections).join(", ")}» одоо ${row.stock} ш`);
            if (changed.length) return refuse(409, `Үлдэгдэл энэ хооронд өөрчлөгдсөн: ${changed.join(", ")}. Шалгаад дахин хадгална уу.`, { code: "STOCK_CHANGED", stock: found.stock, skuStocks: found.skuStocks });
          }
          const next = applyRound(found, body);
          if (next.stock < found.reserved) return refuse(409, `Нөөцлөгдсөн ${found.reserved} ширхэгээс бага үлдэгдэл тавих боломжгүй.`);
          row.rounds = row.rounds.map((r) => (r === found ? next : r));
          return { body: { data: roundView(row, next) } };
        });
      }
      return null;
    };
  } });
}
