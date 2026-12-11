import { test } from "node:test";
import assert from "node:assert/strict";
import {
  taxYearStart, taxYear, onItsWay, recent, formatPounds, splitPounds, formatUsd, landLabel, journeyProgress,
  greeting, londonNow, changePct, staleLabel, shortDate, tileDate, keptPence, type Payout,
} from "./money.ts";

const p = (paid: string, land: string, usd: number, rate: number, opts: Partial<Payout> = {}): Payout => ({
  id: paid, usd_cents: usd, paid_on: paid, expected_land_on: land, market_rate: rate, rate_final: true,
  estimated_gbp_pence: null, actual_gbp_pence: null, status: "landed", ...opts,
});

// The real rows on 8 Nov 2026 (bank amounts confirmed).
const REAL: Payout[] = [
  p("2026-09-09", "2026-09-11", 57200, 0.7372, { actual_gbp_pence: 41784 }),
  p("2026-09-16", "2026-09-18", 103800, 0.74317, { actual_gbp_pence: 76427 }),
  p("2026-09-16", "2026-09-18", 24600, 0.74317, { actual_gbp_pence: 18114 }),
  p("2026-09-23", "2026-09-25", 32000, 0.75322, { actual_gbp_pence: 23941 }),
  p("2026-09-23", "2026-09-25", 16200, 0.75322, { actual_gbp_pence: 12120 }),
  p("2026-09-30", "2026-10-02", 25100, 0.75265, { actual_gbp_pence: 18731 }),
  p("2026-10-07", "2026-10-09", 9800, 0.75731, { actual_gbp_pence: 7344 }),
  p("2026-10-21", "2026-10-23", 26000, 0.74617, { actual_gbp_pence: 19216 }),
  p("2026-10-28", "2026-10-30", 75300, 0.75258, { actual_gbp_pence: 55982 }),
  p("2026-11-04", "2026-11-06", 18800, 0.74075, { actual_gbp_pence: 13815 }),
];

test("tax year starts 6 April", () => {
  assert.equal(taxYearStart("2026-11-08"), "2026-04-06");
  assert.equal(taxYearStart("2027-04-05"), "2026-04-06");
  assert.equal(taxYearStart("2027-04-06"), "2027-04-06");
});

test("real payouts: £2,874.74 earned this tax year", () => {
  const t = taxYear(REAL, "2026-11-08");
  assert.equal(t.totalPence, 287474);
  assert.equal(t.count, 10);
  assert.equal(formatPounds(t.keptPence), "£27.31"); // £2,902.05 at market − £2,874.74
});

test("on its way: excluded from the total, shown in its own card", () => {
  const way = p("2026-11-11", "2026-11-13", 32600, 0.7461, { status: "on_its_way", estimated_gbp_pence: 24086, actual_gbp_pence: null });
  const rows = [...REAL, way];
  assert.equal(taxYear(rows, "2026-11-12").totalPence, 287474);
  assert.equal(onItsWay(rows)?.id, "2026-11-11");
  assert.equal(onItsWay(REAL), null);
});

test("payouts from last tax year don't count", () => {
  const old = p("2026-03-30", "2026-04-01", 50000, 0.78, { actual_gbp_pence: 38600 });
  assert.equal(taxYear([old, ...REAL], "2026-11-08").count, 10);
});

test("recent: newest landed first", () => {
  assert.deepEqual(recent(REAL).map((r) => r.paid_on), ["2026-11-04", "2026-10-28", "2026-10-21"]);
});

test("kept by Stripe on one payout", () => {
  assert.equal(keptPence(REAL[9]), 111); // £139.26 at market − £138.15
});

test("formatting", () => {
  assert.equal(formatPounds(287474), "£2,874.74");
  assert.equal(formatPounds(-150), "−£1.50");
  assert.deepEqual(splitPounds(287474), { whole: "2,874", frac: ".74" });
  assert.deepEqual(splitPounds(0), { whole: "0", frac: ".00" });
  assert.equal(formatUsd(128400), "$1,284");
  assert.equal(formatUsd(18747), "$187.47");
  assert.equal(shortDate("2026-11-06"), "Fri 6 Nov");
  assert.deepEqual(tileDate("2026-11-06"), { day: "06", month: "NOV" });
});

test("land labels", () => {
  assert.equal(landLabel("2026-11-13", "2026-11-11"), "Lands Fri");
  assert.equal(landLabel("2026-11-12", "2026-11-11"), "Lands tomorrow");
  assert.equal(landLabel("2026-11-11", "2026-11-11"), "Lands today");
  assert.equal(landLabel("2026-11-20", "2026-11-11"), "Lands Fri 20 Nov");
  assert.equal(landLabel("2026-11-06", "2026-11-08"), "Landed Fri 6 Nov");
});

test("journey progress", () => {
  assert.equal(journeyProgress("2026-11-11", "2026-11-13", "2026-11-12"), 0.5);
  assert.equal(journeyProgress("2026-11-11", "2026-11-13", "2026-11-20"), 1);
  assert.equal(journeyProgress("2026-11-11", "2026-11-13", "2026-11-10"), 0);
});

test("greeting and London time", () => {
  assert.equal(greeting(8), "Good morning,");
  assert.equal(greeting(14), "Good afternoon,");
  assert.equal(greeting(22), "Good evening,");
  assert.deepEqual(londonNow(new Date("2026-07-15T23:30:00Z")), { date: "2026-07-16", hour: 0 });
});

test("rate pill change and staleness", () => {
  assert.equal(changePct(0.7488, 0.7459).toFixed(2), "0.39");
  const now = new Date("2026-11-08T23:00:00Z");
  assert.equal(staleLabel("2026-11-08T22:22:00Z", now), null); // 38 minutes
  assert.equal(staleLabel("2026-11-08T22:00:00Z", now), "1h ago");
  assert.equal(staleLabel("2026-11-08T20:07:00Z", now), "2h ago");
  assert.equal(staleLabel("2026-11-05T20:07:00Z", now), "3d ago");
});

import { depositFor, firstCheck, keptLabel, parsePounds } from "./money.ts";

test("a combined deposit adds up its payouts", () => {
  const d = depositFor(REAL, "2026-09-16");
  assert.equal(d.payouts.length, 2);
  assert.equal(d.usdCents, 128400);
  assert.equal(d.actualPence, 94541);
  assert.equal(d.marketPence, 77141 + 18282);
  assert.equal(d.landOn, "2026-09-18");
});

test("first payout check only before anything is confirmed", () => {
  assert.equal(firstCheck(REAL), null);
  const fresh = [p("2026-11-11", "2026-11-13", 32600, 0.7461, { estimated_gbp_pence: 24086 })];
  assert.equal(firstCheck(fresh)?.paidOn, "2026-11-11");
  assert.equal(firstCheck([{ ...fresh[0], status: "on_its_way" }]), null);
});

test("kept label and typed amounts", () => {
  const d = depositFor(REAL, "2026-11-04");
  assert.equal(keptLabel(d, 13815), "£1.11 · 0.80%");
  assert.equal(parsePounds("138.15"), 13815);
  assert.equal(parsePounds("£1,138.5"), 113850);
  assert.equal(parsePounds("138."), null);
  assert.equal(parsePounds("abc"), null);
});

import { monthlyCheck, lastTaxYearChip, toCsv } from "./money.ts";

test("monthly check: cut stale for 30+ days and a fresh unconfirmed deposit", () => {
  const fresh = p("2026-12-09", "2026-12-11", 32600, 0.7461, { estimated_gbp_pence: 24086 });
  const rows = [...REAL, fresh];
  assert.equal(monthlyCheck(rows, "2026-11-09T01:00:00Z", "2026-12-14")?.paidOn, "2026-12-09"); // 35 days since
  assert.equal(monthlyCheck(rows, "2026-11-20T01:00:00Z", "2026-12-14"), null); // confirmed recently
  assert.equal(monthlyCheck(rows, "2026-11-09T01:00:00Z", "2026-12-20"), null); // landed over a week ago
  assert.equal(monthlyCheck([fresh], null, "2026-12-14"), null); // nothing confirmed yet: first check instead
});

test("new tax year: last year's total for 30 days from 6 April", () => {
  assert.equal(lastTaxYearChip(REAL, "2027-04-10"), 287474);
  assert.equal(lastTaxYearChip(REAL, "2027-05-07"), null);
  assert.equal(lastTaxYearChip(REAL, "2026-11-09"), null); // previous year had nothing
});

test("CSV export", () => {
  const csv = toCsv(REAL.slice(8));
  assert.equal(csv, [
    "paid_on,land_date,usd,market_rate_usd_gbp,gbp,gbp_is,kept_by_stripe_gbp,status",
    "2026-10-28,2026-10-30,753.00,0.752580,559.82,confirmed,6.87,landed",
    "2026-11-04,2026-11-06,188.00,0.740750,138.15,confirmed,1.11,landed",
    "",
  ].join("\n"));
});
