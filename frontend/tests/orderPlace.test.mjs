import assert from "node:assert/strict";
import { test } from "node:test";
import "./helpers/tsImports.mjs";

const { orderPlace } = await import("../features/orders/lib/orderPlace.ts");
const at = (search) => { const query = new URLSearchParams(search), place = orderPlace((key) => query.get(key)); return place.from ? [place.view, place.from.tab, place.from.sub] : [place.view]; };

test("хуучин холбоос бүр аль хуудсанд очих вэ", () => {
  const want = {
    "": ["people"], "tab=arrived": ["people"], "q=x": ["people"],
    "status=NEW": ["unpaid"], "status=NEW&stage=active": ["unpaid"], "stage=cancelled": ["cancelled"], "status=CANCELLED": ["cancelled"],
    "status=CONFIRMED": ["people", "ordered", "waiting"], "status=IN_BATCH": ["people", "ordered", "waiting"], "status=IN_TRANSIT&stage=active": ["people", "ordered", "transit"],
    "status=ARRIVED": ["people", "arrived", null], "status=HANDED_OVER": ["people", "taken", null], "stage=done": ["people", "taken", null],
    "stage=active": ["list"], "claimed=1": ["list"], "deleted=1": ["list"], "batch=b1&status=ARRIVED": ["list"], "list=1&status=NEW": ["list"], "status=toString": ["list"],
  };
  for (const [search, place] of Object.entries(want)) assert.deepEqual(at(search), place, search);
  // «Олгосон, төлбөр дутуу»: «Олгосон» цэс төлсөн, дутууг хамт харуулдаг тул утга нь өөр.
  assert.deepEqual(at("stage=active&status=HANDED_OVER"), ["list"]);
});
