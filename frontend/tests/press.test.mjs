import assert from "node:assert/strict";
import { test } from "node:test";
import { createPress, DONE_MS, MIN_SHOWN_MS, SHOW_AFTER_MS } from "../lib/press.ts";

function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };

function setup(t) {
  t.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const seen = [];
  return { press: createPress((phase) => seen.push(phase)), seen, tick: (ms) => t.mock.timers.tick(ms) };
}

test("five fast presses call the handler once, and the next press works after it ends", async (t) => {
  const { press } = setup(t);
  const work = deferred();
  let calls = 0;
  const save = () => { calls += 1; return work.promise; };
  for (let i = 0; i < 5; i++) press.run(save);
  assert.equal(calls, 1);
  work.resolve();
  await flush();
  press.run(save);
  assert.equal(calls, 2);
});

test("a handler that returns nothing never waits", (t) => {
  const { press, seen, tick } = setup(t);
  press.run(() => undefined);
  press.run(() => undefined);
  tick(1_000);
  assert.deepEqual(seen, []);
});

test("a short wait shows no spinner; a shown spinner does not flicker", async (t) => {
  const { press, seen, tick } = setup(t);
  const quick = deferred();
  press.run(() => quick.promise);
  tick(SHOW_AFTER_MS - 1);
  quick.resolve();
  await flush();
  assert.deepEqual(seen, ["busy", "idle"]);

  const slow = deferred();
  press.run(() => slow.promise);
  tick(SHOW_AFTER_MS + 10);
  slow.resolve();
  await flush();
  assert.deepEqual(seen.slice(2), ["busy", "waiting"]);
  tick(MIN_SHOWN_MS);
  assert.deepEqual(seen.slice(2), ["busy", "waiting", "idle"]);
});

test("only a handler that resolves true says it is done", async (t) => {
  const { press, seen, tick } = setup(t);
  for (const [value, phases] of [[true, ["busy", "done", "idle"]], [undefined, ["busy", "idle"]], [false, ["busy", "idle"]]]) {
    seen.length = 0;
    press.run(async () => value);
    await flush();
    tick(DONE_MS);
    assert.deepEqual(seen, phases, String(value));
  }
});

test("a failed handler unlocks the button and its error still reaches the browser log", async (t) => {
  const { press, seen } = setup(t);
  await assert.rejects(press.run(async () => { throw new Error("offline"); }), /offline/);
  assert.deepEqual(seen, ["busy", "idle"]);
});

test("a button that left the page is not updated", async (t) => {
  const { press, seen } = setup(t);
  const work = deferred();
  const later = [];
  const leave = press.resume((phase) => later.push(phase));
  press.run(() => work.promise);
  leave();
  work.resolve(true);
  await flush();
  assert.deepEqual(seen, []);
  assert.deepEqual(later, ["busy"]);
});
