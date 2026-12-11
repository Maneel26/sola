import { test } from "node:test";
import assert from "node:assert/strict";
import { handleResolve, type ResolveDeps } from "./handler.ts";

function deps(status = "failed") {
  const payouts: { usd_cents: number; paid_on: string }[] = [];
  const marks: [string, string][] = [];
  let after = 0;
  const d: ResolveDeps = {
    async authUser(t) { return t === "tok" ? "auth-1" : null; },
    store: {
      async userForAuth(a) { return a === "auth-1" ? "user-1" : null; },
      async email(u, id) {
        return u === "user-1" && id === "e1" ? { id: "e1", date_header: "Wed, 18 Nov 2026 17:30:00 +0000", received_at: "2026-11-18T17:35:00Z", parse_status: status } : null;
      },
      async insertPayout(row) {
        if (payouts.some((p) => p.paid_on === row.paid_on && p.usd_cents === row.usd_cents)) return null;
        payouts.push(row); return "p1";
      },
      async markEmail(id, s) { marks.push([id, s]); },
    },
    async afterPayout() { after++; },
  };
  return { d, payouts, marks, after: () => after };
}

const req = (body: unknown, token: string | null = "tok") =>
  new Request("http://x", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) });

test("saving an amount creates the payout on the email's date, then estimates and notifies", async () => {
  const { d, payouts, marks, after } = deps();
  const res = await handleResolve(req({ emailId: "e1", action: "save", usdCents: 41000 }), d);
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { status: "payout_created", paidOn: "2026-11-18", payoutId: "p1" });
  assert.deepEqual(payouts.map((p) => [p.usd_cents, p.paid_on]), [[41000, "2026-11-18"]]);
  assert.deepEqual(marks, [["e1", "parsed"]]);
  assert.equal(after(), 1);
});

test("not a payout: marked, nothing created", async () => {
  const { d, payouts, marks } = deps();
  const res = await handleResolve(req({ emailId: "e1", action: "not_payout" }), d);
  assert.equal(res.status, 200);
  assert.equal(payouts.length, 0);
  assert.deepEqual(marks, [["e1", "not_payout"]]);
});

test("refuses bad amounts, someone else's email, and emails already sorted", async () => {
  assert.equal((await handleResolve(req({ emailId: "e1", action: "save", usdCents: 41000.5 }), deps().d)).status, 422);
  assert.equal((await handleResolve(req({ emailId: "e1", action: "save", usdCents: 50 }), deps().d)).status, 422);
  assert.equal((await handleResolve(req({ emailId: "other", action: "save", usdCents: 41000 }), deps().d)).status, 404);
  assert.equal((await handleResolve(req({ emailId: "e1", action: "save", usdCents: 41000 }), deps("parsed").d)).status, 409);
  assert.equal((await handleResolve(req({ emailId: "e1", action: "save", usdCents: 41000 }, null), deps().d)).status, 401);
  assert.equal((await handleResolve(req({ emailId: "e1", action: "maybe" }), deps().d)).status, 400);
});
