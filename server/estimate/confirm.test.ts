import { test } from "node:test";
import assert from "node:assert/strict";
import { checkAmount, marketValuePence, splitDeposit } from "./confirm.ts";

const nov4 = [{ id: "a", usd_cents: 18800, market_rate: 0.74075 }];
const sep16 = [{ id: "big", usd_cents: 103800, market_rate: 0.74317 }, { id: "small", usd_cents: 24600, market_rate: 0.74317 }];

test("market value of a deposit", () => {
  assert.equal(marketValuePence(nov4), 13926);
  assert.equal(marketValuePence([{ id: "x", usd_cents: 100, market_rate: null }]), null);
});

test("real bank amounts are accepted", () => {
  assert.equal(checkAmount(nov4, 13815), null);
  assert.equal(checkAmount(sep16, 94541), null);
});

test("typos and impossible amounts are refused with the reason", () => {
  assert.match(checkAmount(nov4, 1381)!, /over 10% below the £139.26/);
  assert.match(checkAmount(nov4, 15000)!, /more than the £139.26/);
  assert.match(checkAmount(nov4, 0)!, /Enter the amount/);
  assert.match(checkAmount(nov4, 138.15)!, /Enter the amount/); // pounds instead of pence never reach here, but stay safe
  assert.match(checkAmount([{ id: "x", usd_cents: 100, market_rate: null }], 70)!, /isn't known yet/);
});

test("a combined deposit splits by dollars and adds up exactly", () => {
  assert.deepEqual(splitDeposit(sep16, 94541), [{ id: "big", pence: 76428 }, { id: "small", pence: 18113 }]);
  assert.deepEqual(splitDeposit(nov4, 13815), [{ id: "a", pence: 13815 }]);
  const three = [{ id: "a", usd_cents: 100, market_rate: 1 }, { id: "b", usd_cents: 100, market_rate: 1 }, { id: "c", usd_cents: 100, market_rate: 1 }];
  const split = splitDeposit(three, 100);
  assert.equal(split.reduce((s, x) => s + x.pence, 0), 100);
  assert.deepEqual(split.map((x) => x.pence).sort(), [33, 33, 34]);
});
