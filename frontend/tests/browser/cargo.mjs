/** «Ачаа» хуурамч сервер. Дүрэм нь backend/src/modules/cargo, services/arrivals.ts-тэй ижил: тоо зөрвөл 409, түлхүүр давтагдвал нэг удаа, буцаалт зөвхөн тэр ирэлт. */
import { createHash } from "node:crypto";
import { adminServer, LONG, NAMES, picture } from "./admin.mjs";
import { arrived, smsToken, ubDay } from "./stock.mjs";

const sum = (rows, of) => rows.reduce((total, entry) => total + of(entry), 0);
const at = (ahead, hour = 12) => new Date(`${ubDay(ahead)}T${String(hour).padStart(2, "0")}:00:00+08:00`).toISOString();
export const RACK = "Хувцасны өлгүүр тавиур", SHOE = "Үүдний гутлын шүүгээ", BED = "Модон ор", COAT = "Охидын ягаан куртик", CHAIR = "Итали хос ширээ", LAMP = "Ус буцалгагч";
const keyOf = (selections) => JSON.stringify(Object.entries(selections).sort());
export const variant = (label, ordered, fee = null, arrivedQty = 0) => ({ label, selections: label ? { Өнгө: label } : {}, ordered, arrived: arrivedQty, fee });
/** `day` — хаагдсан, гарсан өдөр. `people` — захиалсан хүний дугаар: `server.people`. */
export const good = (id, name, day, variants, more = {}) => ({ roundId: id, productId: `p-${id}`, name, image: picture, closed: day, shipped: null, batchId: null, variants, people: [0, 1], unpaidQty: 0, notes: [], changes: [], ...more });
const waitingOf = (row) => sum(row.variants, (v) => v.ordered - v.arrived);

export const goodsOf = () => [
  good("a1", RACK, -1, [variant("Хар", 6), variant("Цагаан", 4)], { unpaidQty: 2 }),
  good("a2", SHOE, -1, [variant("", 3)]),
  good("a3", BED, -4, [variant("160 см", 5), variant("180 см", 2)]),
  good("t1", COAT, -20, [variant("Ягаан", 5, 5000), variant("Цэнхэр", 3, 5000)], { shipped: -15, batchId: "b1", people: [0, 1, 2] }),
  good("t2", CHAIR, -8, [variant("", 4)], { shipped: -3, batchId: "b2", people: [3] }),
  good("t3", LAMP, -8, [variant("", 6, 8000, 2)], { shipped: -3, batchId: "b2", people: [1, 4] }),
];
/** Ирсэн бараагаа аваагүй хүмүүс. `sms` — backend/src/modules/cargo/people.ts-тэй ижил төлөв. */
const personOf = (i, more) => ({ id: `c${i}`, name: NAMES[i % NAMES.length], phone: `9900${String(1000 + i)}`, names: [LAMP], images: [picture], pieces: 1, since: at(-1), day: ubDay(-1), sms: "none", smsAt: null, smsFailed: false, freeDaysLeft: 13, storageDue: 0, delivery: false, ...more });
export const peopleOf = () => [
  personOf(0, { names: [LAMP, RACK, BED], images: [picture, `${picture}#2`, `${picture}#3`], pieces: 4 }),
  personOf(1, { sms: "new", smsAt: at(-6) }),
  personOf(2, { since: at(-22), day: ubDay(-22), sms: "sent", smsAt: at(-22), freeDaysLeft: 0, storageDue: 14000 }),
  personOf(3, { since: at(-22), day: ubDay(-22), sms: "no_phone", phone: null, freeDaysLeft: null, delivery: true }),
];

export function cargoServer({ role = "ADMIN", goods = goodsOf(), people = peopleOf(), long = false, many = 0, more } = {}) {
  return adminServer({ role, orders: arrived(2), more: (server, tools) => {
    const { full, refuse, write } = tools;
    Object.assign(server, { rounds: goods, people, groups: [], shipments: [], shipKeys: new Map(), receiveKeys: new Map(), sms: [], smsExtra: 0, smsReply: null, slow: {}, swaps: [] });
    for (let i = 0; i < many; i++) server.rounds.push(good(`m${i}`, `${[RACK, SHOE, BED, COAT][i % 4]} ${i + 10}`, -1 - Math.floor(i / 20), [variant("Хар", 2), variant("Цагаан", 1)], i % 2 ? { shipped: -1 - Math.floor(i / 20), batchId: "b9" } : {}));
    if (long) { server.rounds.forEach((row) => { row.name = LONG.product; row.variants.forEach((v) => { if (v.label) Object.assign(v, { label: LONG.name, selections: { Өнгө: `${LONG.name}${row.variants.indexOf(v)}` } }); }); }); server.people.forEach((row) => { row.name = LONG.name; row.names = row.names.map(() => LONG.product); }); }
    // Өмнө нь ирсэн 2 ширхэг нь бүртгэлтэй.
    const lamp = server.rounds.find((row) => row.roundId === "t3");
    if (lamp) server.groups.push({ groupId: "g0", at: at(-1, 15), by: "Т. Админ", rows: [{ roundId: "t3", selections: {}, qty: 2, fee: 8000 }] });
    const reply = (data, meta) => ({ delay: server.delay, body: { data, ...(meta && { meta }) } });
    const roundOf = (id) => server.rounds.find((row) => row.roundId === id);
    const variantOf = (id, selections) => roundOf(id).variants.find((v) => keyOf(v.selections) === keyOf(selections));
    const changed = (id, title, lines) => roundOf(id).changes.unshift({ id: `h${roundOf(id).changes.length}`, at: new Date().toISOString(), by: "Т. Админ", title, lines });
    const live = () => server.groups.filter((group) => !group.undoneAt);
    const arrivals = () => live().flatMap((group) => [...new Set(group.rows.map((row) => row.roundId))].map((id) => {
      const rows = group.rows.filter((row) => row.roundId === id);
      return { id: `${group.groupId}:${id}`, roundId: id, groupId: group.groupId, name: roundOf(id).name, image: picture, at: group.at, by: group.by, qty: sum(rows, (row) => row.qty), people: roundOf(id).people.length, source: group.source ?? "ARRIVAL", variants: rows.map((row) => ({ selections: row.selections, qty: row.qty, cargoFee: row.fee })) };
    }));
    const inStage = (stage) => (stage === "arrived"
      ? arrivals().map((row) => ({ id: row.id, name: row.name, roundId: row.roundId, qty: row.qty, day: new Date(new Date(row.at).getTime() + 8 * 3_600_000).toISOString().slice(0, 10) }))
      : server.rounds.filter((row) => (stage === "print" ? row.shipped === null : row.shipped !== null && waitingOf(row) > 0)).map((row) => ({ id: row.roundId, roundId: row.roundId, name: row.name, qty: waitingOf(row), day: ubDay(stage === "print" ? row.closed : row.shipped) })));
    const goodOf = { print: (id) => {
      const row = roundOf(id);
      return row && row.shipped === null && { roundId: id, roundNo: 1, productId: row.productId, name: row.name, image: picture, status: "CLOSED", closed: true, state: "waiting", batch: null, arrivedQty: 0, leadMinDays: 10, leadMaxDays: 15, closeAt: at(row.closed), createdAt: at(-30), daysOpen: 5, daysSinceClose: -row.closed, sellPrice: 285000, customerCount: row.people.length, orderCount: 2, qty: waitingOf(row), unpaidQty: row.unpaidQty, revenue: 0, byVariant: row.variants.map((v) => ({ selections: v.selections, size: null, color: v.label || null, qty: v.ordered })) };
    }, transit: (id) => {
      const row = roundOf(id);
      return row && row.shipped !== null && waitingOf(row) > 0 && { id, roundId: id, name: row.name, image: picture, shippedAt: at(row.shipped), ordered: sum(row.variants, (v) => v.ordered), arrived: sum(row.variants, (v) => v.arrived), waiting: waitingOf(row), people: row.people.length, variants: row.variants.map((v) => ({ selections: v.selections, ordered: v.ordered, arrived: v.arrived, waiting: v.ordered - v.arrived, cargoFee: v.fee })) };
    }, arrived: (id) => arrivals().find((row) => row.id === id) };
    const shipmentRow = (row) => { const here = row.rounds.map(roundOf), got = here.filter((one) => sum(one.variants, (v) => v.arrived) > 0); return { id: row.id, createdAt: row.at, by: "Т. Админ", goods: row.rounds.length, pieces: row.pieces, left: here.length, undoneAt: row.undoneAt ?? null, reason: row.undoneAt || got.length === 0 ? null : `«${got[0].name}» ирсэн гэж бүртгэгдсэн тул буцаахгүй.` }; };
    /** Нэг ирэлт, эсвэл түүний нэг барааг буцаана. `server.blocked` — олгосон, төлсөн хүн. */
    const undo = (groupId, roundId) => {
      const group = server.groups.find((row) => row.groupId === groupId);
      if (group.undoneAt) return reply({ goods: 0, pieces: 0, told: 0, already: true });
      if (server.blocked) return refuse(409, server.blocked, { code: "CARGO_PAID" });
      const rows = group.rows.filter((row) => !roundId || row.roundId === roundId);
      for (const row of rows) variantOf(row.roundId, row.selections).arrived -= row.qty;
      if (rows.length === group.rows.length) group.undoneAt = new Date().toISOString(); else group.rows = group.rows.filter((row) => !rows.includes(row));
      return reply({ goods: new Set(rows.map((row) => row.roundId)).size, pieces: sum(rows, (row) => row.qty), told: server.told ?? 0, already: false });
    };
    const recipientsOf = (ids, resend) => server.people.filter((row) => ids.includes(row.id) && row.phone && (resend ? row.sms === "sent" : row.sms === "none" || row.sms === "new")).map((row) => ({ orderId: `o-${row.id}`, customerId: row.id, orders: [{ id: `o-${row.id}`, goods: row.names[0], orderedAt: at(-30) }], name: row.name, phone: row.phone, text: `Tanii ${row.pieces} baraa irlee.`, segments: 1 }));
    const own = more?.(server, tools);

    return ({ method, path, query, body, key }) => {
      const mine = own?.({ method, path, query, body, key });
      if (mine) return mine;
      if (!/^\/admin\/(cargo|batches)/.test(path)) return null;
      if (!full) return { status: 403, body: { error: { code: "FORBIDDEN", message: "Хандах эрхгүй." } } };
      const q = new URLSearchParams(query), rest = path.replace("/admin/cargo", ""), slow = server.slow[rest] ?? 0;
      if (rest === "/days") {
        const text = (q.get("q") ?? "").toLowerCase(), stage = q.get("stage"), days = new Map();
        for (const row of inStage(stage)) if (row.name.toLowerCase().includes(text) && (stage !== "arrived" || !q.get("good") || row.roundId === q.get("good"))) days.set(row.day, [...(days.get(row.day) ?? []), row]);
        return { ...reply({ days: [...days].sort(([a], [b]) => (stage === "transit" ? a.localeCompare(b) : b.localeCompare(a))).map(([day, rows]) => ({ day, goods: rows.map(({ id, qty }) => ({ id, qty })), images: rows.slice(0, 6).map(() => picture) })), more: false }), delay: server.delay + slow };
      }
      if (rest === "/goods") return { ...reply(q.get("ids").split(",").map(goodOf[q.get("stage")]).filter(Boolean)), delay: server.delay + slow };
      const detail = /^\/goods\/(\w+)$/.exec(rest);
      if (detail) {
        const row = roundOf(detail[1]);
        return reply({ roundId: row.roundId, productId: row.productId, batchId: row.batchId, name: row.name, image: picture, cargoFee: row.variants[0].fee ?? 0, variants: row.variants.map((v) => ({ key: keyOf(v.selections), selections: v.selections, label: v.label, orderedQty: v.ordered, arrivedQty: v.arrived, remainingQty: v.ordered - v.arrived, waitingCustomers: 1, handedOverQty: 0, cargoFee: v.fee ?? 0 })), notes: row.notes,
          arrivals: server.groups.filter((group) => group.rows.some((one) => one.roundId === row.roundId)).map((group) => ({ groupId: group.groupId, at: group.at, by: group.by, qty: group.undoneAt ? null : sum(group.rows.filter((one) => one.roundId === row.roundId), (one) => one.qty), undoneAt: group.undoneAt ?? null, undoneBy: group.undoneAt ? "Т. Админ" : null })), shipments: server.shipments.filter((one) => one.rounds.includes(row.roundId)).map(shipmentRow), changes: row.changes });
      }
      if (rest === "/ship") return write(() => {
        if (server.shipKeys.has(key)) return server.shipKeys.get(key);
        const changes = body.rounds.flatMap((seen) => seen.variants.flatMap((v) => { const now = variantOf(seen.roundId, v.selections)?.ordered ?? 0; return now === v.qty ? [] : [{ roundId: seen.roundId, name: roundOf(seen.roundId).name, label: Object.values(v.selections).join(", "), seen: v.qty, now }]; }));
        if (changes.length > 0) return refuse(409, "Хэвлэснээс хойш тоо өөрчлөгдсөн.", { code: "COUNT_CHANGED", changes });
        const pieces = sum(body.rounds, (row) => row.qty), id = `s${server.shipments.length + 1}`;
        for (const { roundId } of body.rounds) Object.assign(roundOf(roundId), { shipped: 0, batchId: `n${id}` });
        server.shipments.push({ id, at: new Date().toISOString(), rounds: body.rounds.map((row) => row.roundId), pieces });
        const done = { status: 201, ...reply({ shipmentId: id, goods: body.rounds.length, pieces }) };
        server.shipKeys.set(key, done);
        return done;
      });
      const back = /^\/shipments\/(\w+)\/undo$/.exec(rest);
      if (back) return write(() => { const row = server.shipments.find((one) => one.id === back[1]); row.undoneAt = new Date().toISOString(); for (const id of row.rounds) Object.assign(roundOf(id), { shipped: null, batchId: null }); return reply({ goods: row.rounds.length, already: false }); });
      if (rest === "/receive") return write(() => {
        if (server.receiveKeys.has(key)) return server.receiveKeys.get(key);
        if (body.lines.some((line) => line.cargoFee === null)) return refuse(400, "Каргоо бичнэ үү.", { code: "CARGO_EMPTY" });
        if (!body.zeroOk && body.lines.some((line) => line.cargoFee === 0)) return refuse(400, "Карго 0₮ байна.", { code: "CARGO_ZERO" });
        if (body.lines.some((line) => variantOf(line.roundId, line.selections).arrived !== line.seen)) return refuse(409, "Өөр ажилтан ирсэн тоог нь өөрчилсөн байна. Шинэ тоог шалгаад дахин дарна уу.", { code: "ARRIVAL_CHANGED" });
        const groupId = `g${server.groups.length + 1}`;
        for (const line of body.lines) Object.assign(variantOf(line.roundId, line.selections), { arrived: line.seen + line.add, fee: line.cargoFee });
        server.groups.push({ groupId, at: new Date().toISOString(), by: "Т. Админ", rows: body.lines.map((line) => ({ roundId: line.roundId, selections: line.selections, qty: line.add, fee: line.cargoFee })) });
        const ids = [...new Set(body.lines.map((line) => line.roundId))], done = { status: 201, ...reply({ groupId, goods: ids.length, pieces: sum(body.lines, (line) => line.add), people: new Set(ids.flatMap((id) => roundOf(id).people)).size }) };
        server.receiveKeys.set(key, done);
        return done;
      });
      if (rest === "/arrivals/undo") return write(() => undo(body.groupId, body.roundId));
      if (rest === "/people") return reply(server.people);
      if (rest === "/people/of") return reply([...new Set(body.arrivals.flatMap((id) => roundOf(id.split(":")[1]).people))].map((i) => `c${i}`).filter((id) => server.people.some((row) => row.id === id)));
      if (rest === "/sms/preview") {
        const recipients = recipientsOf(body.customerIds, body.resend), told = server.people.filter((row) => body.customerIds.includes(row.id));
        const skipped = told.flatMap((row) => { const kind = !row.phone ? "no_phone" : row.sms === "sent" && !body.resend ? "already_sent" : row.sms === "waiting" ? "waiting" : null; return kind ? [{ orderId: `o-${row.id}`, customerId: row.id, name: row.name, phone: row.phone, orders: [], kind, reason: "" }] : []; });
        return { ...reply({ sender: "72220011", channel: "shop", template: true, priceEach: server.price === undefined ? 55 : server.price, lowBalance: server.lowBalance ?? false, recipients, skipped, previewToken: smsToken(recipients) }), delay: server.delay + (body.resend ? slow : 0) };
      }
      if (rest === "/sms") return write(() => {
        const recipients = recipientsOf(body.customerIds, body.resend);
        const token = createHash("sha256").update(["shop", body.resend ? "order-resend" : "order", ...recipients.map((entry) => `${entry.orderId}\n${entry.text}`).sort()].join("\n--\n")).digest("hex");
        if (token !== body.previewToken || recipients.length !== body.orderIds.length) return refuse(409, "Жагсаалт өөрчлөгдсөн байна.");
        if (server.smsReply) return reply(server.smsReply(recipients));
        for (const entry of recipients) { server.sms.push(entry.customerId); Object.assign(server.people.find((row) => row.id === entry.customerId), { sms: "sent", smsAt: new Date().toISOString() }); }
        return reply({ sent: recipients.length, delivered: recipients.length, skipped: 0, spent: recipients.length * 55, stopped: null, failed: [] });
      });
      const batch = /^\/admin\/batches\/(\w+)(\/.*)$/.exec(path);
      if (batch?.[2] === "/arrivals") return write(() => {
        const wrong = body.seen.some((line) => variantOf(line.roundId, line.selections).arrived !== line.arrivedQty);
        if (wrong) return refuse(409, "Өөр ажилтан тоог нь түрүүлж зассан байна. Шинэ тоог шалгана уу.", { code: "ARRIVAL_CHANGED" });
        let allocated = 0, released = 0;
        for (const line of body.lines) { const v = variantOf(line.roundId, line.selections), delta = line.arrivedQty - v.arrived; if (delta > 0) allocated += delta; else released -= delta; v.arrived = line.arrivedQty; if (delta !== 0) changed(line.roundId, "Ирсэн тоог зассан", [`${v.label || "Сонголтгүй"}: нийт ${v.arrived} ш`, ...(body.reason ? [`Шалтгаан: ${body.reason}`] : [])]); }
        for (const note of body.notes ?? []) roundOf(note.roundId).notes.push({ id: `n${roundOf(note.roundId).notes.length}`, kind: note.kind, qty: note.qty, note: note.note, selections: note.selections, by: "Т. Админ", createdAt: new Date().toISOString() });
        return reply({ allocated, released, unused: 0, ordersArrived: 0, ordersReverted: 0 });
      });
      if (batch?.[2] === "/cargo-fees") return write(() => {
        for (const item of body.items) for (const v of item.variants ?? [{ selections: {}, cargoFee: item.cargoFee }]) variantOf(item.roundId, v.selections).fee = v.cargoFee;
        for (const item of body.items) changed(item.roundId, "Карго үнэ зассан", (item.variants ?? [{ selections: null, cargoFee: item.cargoFee }]).map((v) => `${v.selections ? `${variantOf(item.roundId, v.selections).label || "Сонголтгүй"}: ` : ""}${v.cargoFee.toLocaleString("en-US")}₮`));
        return reply({ saved: 1, ordersUpdated: 1, changed: 2, kept: 1, qrLeft: server.qrLeft ?? 0 });
      });
      return null;
    };
  } });
}
