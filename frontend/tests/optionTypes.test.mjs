import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { BASE_TYPES, hasType, typeKey, typesLeft, withType } = await import("../features/catalog/optionTypes.ts");
const { OPTION_PRESETS } = await import("../lib/options.ts");

test("«Код» бэлэн жагсаалтад; дэлгүүр, серверийн үндсэн нэрс ижил", () => {
  assert.ok(OPTION_PRESETS.includes("Код"));
  const source = readFileSync(new URL("../../backend/src/modules/catalog/optionTypes.ts", import.meta.url), "utf8");
  const names = /OPTION_PRESETS = \[([^\]]+)\]/.exec(source)[1].match(/'([^']+)'/g).map((name) => name.slice(1, -1));
  assert.deepEqual([...OPTION_PRESETS], names);
  assert.deepEqual(BASE_TYPES.map((type) => type.id), names.map(() => null), "үндсэн нэрийг хасахгүй");
});

test("том, жижиг үсэг, илүү зай ялгахгүй: бараанд байгаа төрлийг дахин санал болгохгүй, жагсаалтад давхардахгүй", () => {
  assert.equal(typeKey("  ХАЖУУ   Хээ "), "хажуу хээ");
  assert.equal(hasType([{ name: "код " }], "Код"), true);
  assert.deepEqual(typesLeft([{ id: null, name: "Код" }, { id: "1", name: "Хээ" }], [{ name: "КОД" }]), [{ id: "1", name: "Хээ" }]);
  const list = [{ id: "1", name: "Хээ" }];
  assert.deepEqual(withType(list, { id: "2", name: "хээ" }), list);
  assert.deepEqual(withType(list, { id: "2", name: "Урт" }), [...list, { id: "2", name: "Урт" }]);
});
