import { test } from "node:test";
import assert from "node:assert/strict";
import { handleConfirm, type ConfirmDeps } from "./handler.ts";

function deps() {
  const saved: Record<string, number> = {};
  let confirmed = 0;
  const d: ConfirmDeps = {
    async authUser(t) { return t === "good-token" ? "auth-1" : null; },
    store: {
      async userForAuth(a) { return a === "auth-1" ? "user-1" : null; },
      async payoutsOn(_, day) {
        return day === "2026-09-16"
          ? [{ id: "big", usd_cents: 103800, market_rate: 0.74317 }, { id: "small", usd_cents: 24600, market_rate: 0.74317 }]
          : [];
      },
      async saveActual(id, pence) { saved[id] = pence; },
      async markConfirmed() { confirmed++; },
    },
    async refresh() { return 0.0092; },
  };
  return { d, saved, confirmed: () => confirmed };
}

const req = (body: unknown, token: string | null = "good-token", method = "POST") =>
  new Request("http://x/confirm-payout", {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: method === "POST" ? JSON.stringify(body) : undefined,
  });

test("confirms a combined deposit, splits it, and returns the new cut", async () => {
  const { d, saved, confirmed } = deps();
  const res = await handleConfirm(req({ paidOn: "2026-09-16", amountPence: 94541 }), d);
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { saved: [{ id: "big", pence: 76428 }, { id: "small", pence: 18113 }], cut: 0.0092 });
  assert.deepEqual(saved, { big: 76428, small: 18113 });
  assert.equal(confirmed(), 1);
});

test("refuses an unbelievable amount and saves nothing", async () => {
  const { d, saved } = deps();
  const res = await handleConfirm(req({ paidOn: "2026-09-16", amountPence: 9454 }), d);
  assert.equal(res.status, 422);
  assert.match((await res.json()).error, /over 10% below/);
  assert.deepEqual(saved, {});
});

test("needs a signed-in, linked user", async () => {
  const { d } = deps();
  assert.equal((await handleConfirm(req({ paidOn: "2026-09-16", amountPence: 94541 }, null), d)).status, 401);
  assert.equal((await handleConfirm(req({ paidOn: "2026-09-16", amountPence: 94541 }, "bad"), d)).status, 401);
  d.store.userForAuth = async () => null;
  assert.equal((await handleConfirm(req({ paidOn: "2026-09-16", amountPence: 94541 }), d)).status, 403);
});

test("bad input and unknown days", async () => {
  const { d } = deps();
  assert.equal((await handleConfirm(req({ paidOn: "16 Sep", amountPence: 1 }), d)).status, 400);
  assert.equal((await handleConfirm(req({ paidOn: "2026-10-01", amountPence: 1000 }), d)).status, 404);
});

test("answers the browser's CORS preflight", async () => {
  const { d } = deps();
  const res = await handleConfirm(req(null, null, "OPTIONS"), d);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get("access-control-allow-origin"), "*");
});
