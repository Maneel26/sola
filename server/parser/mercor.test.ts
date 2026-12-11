import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseMercorEmail, toCents, londonDate } from "./mercor.ts";

const real = readFileSync(new URL("../fixtures/mercor-2026-10-28.txt", import.meta.url), "utf8");
const MERCOR = "Mercor <team@mercor.com>";
const SUBJECT = "Payout Notification from Mercor";

test("real email: Wed 28 Oct 2026, $753", () => {
  const r = parseMercorEmail({ from: MERCOR, subject: SUBJECT, date: "Wed, 28 Oct 2026 17:37:00 +0000", text: real });
  assert.deepEqual(r, {
    kind: "payout", source: "mercor", usdCents: 75300, paidOn: "2026-10-28",
    promisedBusinessDays: { min: 3, max: 5 },
  });
});

test("same wording, $188 (4 Nov payout)", () => {
  const r = parseMercorEmail({ from: MERCOR, subject: SUBJECT, date: "Wed, 4 Nov 2026 17:12:00 +0000", text: real.replace("$753", "$188") });
  assert.equal(r.kind, "payout");
  if (r.kind === "payout") { assert.equal(r.usdCents, 18800); assert.equal(r.paidOn, "2026-11-04"); }
});

test("cents and thousands separators", () => {
  const r = parseMercorEmail({ from: MERCOR, subject: SUBJECT, date: "Wed, 4 Nov 2026 17:12:00 +0000", text: real.replace("$753 USD", "$1,234.56 USD") });
  assert.equal(r.kind === "payout" && r.usdCents, 123456);
});

test("manually forwarded from Gmail keeps Mercor's date, not the forward date", () => {
  const text = `---------- Forwarded message ---------\nFrom: Mercor <team@mercor.com>\nDate: Wed, Oct 28, 2026 at 5:37 PM\nSubject: Payout Notification from Mercor\nTo: Alex <me@example.com>\n\n${real}`;
  const r = parseMercorEmail({ from: "Alex <me@example.com>", subject: "Fwd: Payout Notification from Mercor", date: "Sun, 8 Nov 2026 00:40:00 +0000", text });
  assert.equal(r.kind === "payout" && r.paidOn, "2026-10-28");
  assert.equal(r.kind === "payout" && r.usdCents, 75300);
});

test("late evening UTC in summer is the next day in London", () => {
  assert.equal(londonDate("Wed, 15 Jul 2026 23:30:00 +0000"), "2026-07-16");
});

test("Mercor email that isn't a payout is ignored", () => {
  const r = parseMercorEmail({ from: MERCOR, subject: "New roles matching your profile", date: "Wed, 4 Nov 2026 10:00:00 +0000", text: "Hi Alex, 3 new roles match your profile." });
  assert.equal(r.kind, "not_payout");
});

test("email from anyone else is ignored", () => {
  const r = parseMercorEmail({ from: "Stripe <notifications@stripe.com>", subject: "Your payout", date: "Wed, 4 Nov 2026 10:00:00 +0000", text: "Your payout of $188 USD is on its way." });
  assert.equal(r.kind, "not_payout");
});

test("payout wording with no readable amount fails loudly", () => {
  const r = parseMercorEmail({ from: MERCOR, subject: SUBJECT, date: "Wed, 4 Nov 2026 17:12:00 +0000", text: "Your payout is on its way." });
  assert.equal(r.kind, "failed");
});

test("toCents", () => {
  assert.equal(toCents("753"), 75300);
  assert.equal(toCents("188.5"), 18850);
  assert.equal(toCents("1,234.56"), 123456);
  assert.equal(toCents("12.345"), null);
});
