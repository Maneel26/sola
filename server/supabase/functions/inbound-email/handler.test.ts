import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handleInbound, bareAddress, type Store, type EmailRow, type PayoutRow } from "./handler.ts";

const real = readFileSync(new URL("../../../fixtures/mercor-2026-10-28.txt", import.meta.url), "utf8");
const SECRET = "test-secret";
const ADDRESS = "alex@gmail.com";
const KEY = "k".repeat(48); // a user's own script key

/** In-memory store with the same duplicate rule as the payouts table. */
function memoryStore() {
  const emails: (EmailRow & { id: string })[] = [];
  const payouts: (PayoutRow & { id: string })[] = [];
  const store: Store = {
    async findUserIdByAddress(a) { return a === ADDRESS ? "user-1" : null; },
    async findUserByKey(k) { return k === KEY ? { id: "user-1", address: ADDRESS } : null; },
    async insertEmail(row) { const id = `email-${emails.length + 1}`; emails.push({ ...row, id }); return id; },
    async insertPayout(row) {
      const dup = payouts.some((p) => p.user_id === row.user_id && p.source === row.source && p.paid_on === row.paid_on && p.usd_cents === row.usd_cents);
      if (dup) return null;
      const id = `payout-${payouts.length + 1}`; payouts.push({ ...row, id }); return id;
    },
  };
  return { store, emails, payouts };
}

const mercorEmail = {
  to: `Alex <${ADDRESS.toUpperCase()}>`,
  from: "Mercor <team@mercor.com>",
  subject: "Payout Notification from Mercor",
  date: "Wed, 28 Oct 2026 17:37:00 +0000",
  messageId: "<abc@mercor.com>",
  text: real,
};

const post = (body: unknown, secret: string | null = SECRET) =>
  new Request("http://localhost/inbound-email", {
    method: "POST",
    headers: { "content-type": "application/json", ...(secret ? { "x-sola-secret": secret } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

test("real Mercor email becomes a payouts row", async () => {
  const { store, emails, payouts } = memoryStore();
  const res = await handleInbound(post(mercorEmail), { secret: SECRET, store });
  assert.equal(res.status, 201);
  assert.deepEqual(await res.json(), { status: "payout_created", emailId: "email-1", payoutId: "payout-1" });
  assert.equal(emails[0].parse_status, "parsed");
  assert.equal(emails[0].to_address, ADDRESS);
  assert.equal(emails[0].date_header, mercorEmail.date);
  assert.deepEqual(payouts[0], {
    id: "payout-1", user_id: "user-1", email_id: "email-1", source: "mercor",
    usd_cents: 75300, paid_on: "2026-10-28", promised_min_days: 3, promised_max_days: 5,
  });
});

test("same payout forwarded twice: email kept, second payout ignored", async () => {
  const { store, emails, payouts } = memoryStore();
  await handleInbound(post(mercorEmail), { secret: SECRET, store });
  const fwd = {
    ...mercorEmail,
    from: "Alex <me@example.com>",
    subject: "Fwd: Payout Notification from Mercor",
    date: "Sun, 8 Nov 2026 00:40:00 +0000",
    text: `---------- Forwarded message ---------\nFrom: Mercor <team@mercor.com>\nDate: Wed, Oct 28, 2026 at 5:37 PM\nSubject: Payout Notification from Mercor\n\n${real}`,
  };
  const res = await handleInbound(post(fwd), { secret: SECRET, store });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { status: "duplicate_payout", emailId: "email-2" });
  assert.equal(emails.length, 2);
  assert.equal(payouts.length, 1);
});

test("Mercor news email is stored as not_payout, no payout", async () => {
  const { store, emails, payouts } = memoryStore();
  const res = await handleInbound(post({ ...mercorEmail, subject: "New roles", text: "3 new roles match your profile." }), { secret: SECRET, store });
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, "not_payout");
  assert.equal(emails[0].parse_status, "not_payout");
  assert.equal(payouts.length, 0);
});

test("unreadable payout email is stored as failed with a reason", async () => {
  const { store, emails, payouts } = memoryStore();
  const res = await handleInbound(post({ ...mercorEmail, text: "Your payout is on its way." }), { secret: SECRET, store });
  assert.equal((await res.json()).status, "failed");
  assert.equal(emails[0].parse_status, "failed");
  assert.match(emails[0].parse_reason ?? "", /no dollar amount/);
  assert.equal(payouts.length, 0);
});

test("unknown address: 404 and nothing stored", async () => {
  const { store, emails } = memoryStore();
  const res = await handleInbound(post({ ...mercorEmail, to: "someone@gmail.com" }), { secret: SECRET, store });
  assert.equal(res.status, 404);
  assert.equal(emails.length, 0);
});

test("wrong or missing secret: 401", async () => {
  const { store, emails } = memoryStore();
  assert.equal((await handleInbound(post(mercorEmail, "nope"), { secret: SECRET, store })).status, 401);
  assert.equal((await handleInbound(post(mercorEmail, null), { secret: SECRET, store })).status, 401);
  // A function deployed without INBOUND_SECRET set must refuse everything.
  assert.equal((await handleInbound(post(mercorEmail, ""), { secret: "", store })).status, 401);
  assert.equal(emails.length, 0);
});

test("bad bodies: 400", async () => {
  const { store } = memoryStore();
  assert.equal((await handleInbound(post("not json"), { secret: SECRET, store })).status, 400);
  assert.equal((await handleInbound(post({ ...mercorEmail, text: undefined }), { secret: SECRET, store })).status, 400);
  assert.equal((await handleInbound(post({ ...mercorEmail, text: "x".repeat(200_001) }), { secret: SECRET, store })).status, 400);
});

test("database error: 500 so the script retries", async () => {
  const { store } = memoryStore();
  store.insertEmail = async () => { throw new Error("connection refused"); };
  const res = await handleInbound(post(mercorEmail), { secret: SECRET, store });
  assert.equal(res.status, 500);
  assert.equal((await res.json()).reason, "connection refused");
});

test("bareAddress", () => {
  assert.equal(bareAddress("Alex <Alex@Gmail.com>"), "alex@gmail.com");
  assert.equal(bareAddress(" a@b.c "), "a@b.c");
});

test("afterPayout runs once for a new payout, not for duplicates or non-payouts", async () => {
  const { store } = memoryStore();
  let runs = 0;
  const deps = { secret: SECRET, store, afterPayout: async () => { runs++; } };
  await handleInbound(post(mercorEmail), deps);
  await handleInbound(post(mercorEmail), deps); // duplicate
  await handleInbound(post({ ...mercorEmail, subject: "New roles", text: "3 new roles match your profile." }), deps);
  assert.equal(runs, 1);
});

test("afterPayout failure is logged; the payout is still created", async () => {
  const { store, payouts } = memoryStore();
  const logs: string[] = [];
  const res = await handleInbound(post(mercorEmail), {
    secret: SECRET, store, log: (m) => logs.push(m), afterPayout: async () => { throw new Error("frankfurter down"); },
  });
  assert.equal(res.status, 201);
  assert.equal(payouts.length, 1);
  assert.deepEqual(logs, ["estimate after payout failed: frankfurter down"]);
});

test("a user's own key works without the server secret", async () => {
  const { store, payouts } = memoryStore();
  const res = await handleInbound(post(mercorEmail, KEY), { secret: SECRET, store });
  assert.equal(res.status, 201);
  assert.equal(payouts[0].user_id, "user-1");
});

test("a key used from a different Gmail is refused with a clear reason", async () => {
  const { store, emails } = memoryStore();
  const res = await handleInbound(post({ ...mercorEmail, to: "other@gmail.com" }, KEY), { secret: SECRET, store });
  assert.equal(res.status, 409);
  assert.match((await res.json()).reason, /belongs to alex@gmail.com, but it runs in other@gmail.com/);
  assert.equal(emails.length, 0);
});

test("an unknown key is refused", async () => {
  const { store } = memoryStore();
  assert.equal((await handleInbound(post(mercorEmail, "x".repeat(48)), { secret: SECRET, store })).status, 401);
});
