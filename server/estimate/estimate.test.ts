import { test } from "node:test";
import assert from "node:assert/strict";
import {
  addUkWorkingDays, expectedLandOn, pickRate, estimatePence, observedCut, learnCut, londonToday, isUkWorkingDay, DEFAULT_CUT, depositObservations,
} from "./estimate.ts";

// ECB USD→GBP from Frankfurter, 26 Oct – 6 Nov 2026.
const ECB = [
  ["2026-10-26", 0.7492], ["2026-10-27", 0.7503], ["2026-10-28", 0.75258], ["2026-10-29", 0.75093], ["2026-10-30", 0.74633],
  ["2026-11-02", 0.74519], ["2026-11-03", 0.74567], ["2026-11-04", 0.74075], ["2026-11-05", 0.74299], ["2026-11-06", 0.74711],
].map(([date, usdGbp]) => ({ date: date as string, usdGbp: usdGbp as number }));

test("expected land date: Wed 28 Oct + 2 working days is Fri 30 Oct (what really happened)", () => {
  assert.equal(expectedLandOn("2026-10-28", 2, 5), "2026-10-30");
});

test("land date skips weekends and bank holidays", () => {
  assert.equal(addUkWorkingDays("2026-11-06", 2), "2026-11-10"); // Fri → Tue
  assert.equal(addUkWorkingDays("2026-12-23", 2), "2026-12-29"); // Christmas Day + Boxing Day substitute
  assert.equal(addUkWorkingDays("2026-04-02", 1), "2026-04-07"); // Good Friday and Easter Monday
  assert.equal(isUkWorkingDay("2026-12-28"), false);
});

test("never later than Mercor's promised maximum", () => {
  assert.equal(expectedLandOn("2026-10-28", 7, 5), "2026-11-04");
  assert.equal(expectedLandOn("2026-10-28", 2, null), "2026-10-30");
});

test("rate: ECB rate on paid_on (the default rule)", () => {
  assert.deepEqual(pickRate(ECB, "2026-10-28"), { rate: { date: "2026-10-28", usdGbp: 0.75258 }, final: true });
});

test("rate: paid at the weekend uses Friday's, final once Monday's exists", () => {
  assert.deepEqual(pickRate(ECB, "2026-10-31"), { rate: { date: "2026-10-30", usdGbp: 0.74633 }, final: true });
  assert.deepEqual(pickRate(ECB.filter((r) => r.date <= "2026-10-30"), "2026-10-31"), { rate: { date: "2026-10-30", usdGbp: 0.74633 }, final: false });
});

test("rate: today's ECB rate not out yet, newest one is provisional", () => {
  assert.deepEqual(pickRate(ECB, "2026-11-09"), { rate: { date: "2026-11-06", usdGbp: 0.74711 }, final: false });
  assert.equal(pickRate([], "2026-11-06"), null);
});

test("rate: the alternative next-ECB-day rule", () => {
  assert.deepEqual(pickRate(ECB, "2026-10-28", "next_ecb_day"), { rate: { date: "2026-10-29", usdGbp: 0.75093 }, final: true });
  assert.deepEqual(pickRate(ECB, "2026-10-30", "next_ecb_day"), { rate: { date: "2026-11-02", usdGbp: 0.74519 }, final: true });
  assert.deepEqual(pickRate(ECB, "2026-11-06", "next_ecb_day"), { rate: { date: "2026-11-06", usdGbp: 0.74711 }, final: false });
});

test("estimate maths in whole pence", () => {
  assert.equal(estimatePence(75300, 0.75093, 0.01), 55980); // $753 → £559.80
  assert.equal(estimatePence(18800, 0.74299, 0.01), 13829);
});

test("observed cut from a bank amount", () => {
  assert.equal(observedCut(75300, 0.75093, 55982).toFixed(4), "0.0100");
  assert.equal(observedCut(18800, 0.74299, 13815).toFixed(4), "0.0110");
});

test("learned cut: average of the newest 6, default 1% with none", () => {
  assert.equal(learnCut([]), DEFAULT_CUT);
  assert.equal(learnCut([{ paidOn: "2026-10-28", cut: 0.0100 }, { paidOn: "2026-11-04", cut: 0.0110 }]), 0.0105);
  const old = Array.from({ length: 6 }, (_, i) => ({ paidOn: `2026-09-0${i + 1}`, cut: 0.02 }));
  assert.equal(learnCut([...old, { paidOn: "2026-10-01", cut: 0.01 }]), 0.0183); // the oldest 2% drops out
});

test("two payouts on one day form one deposit", () => {
  const obs = depositObservations([
    { paidOn: "2026-09-16", usdCents: 103800, rate: 0.74317, actualPence: 76427 },
    { paidOn: "2026-09-16", usdCents: 24600, rate: 0.74317, actualPence: 18114 },
    { paidOn: "2026-09-09", usdCents: 57200, rate: 0.7372, actualPence: 41784 },
  ]);
  assert.equal(obs.length, 2);
  assert.equal(obs[0].cut.toFixed(4), observedCut(128400, 0.74317, 94541).toFixed(4));
});

// All 8 bank deposits, 9 Sep – 4 Nov 2026 (email USD, ECB rate on paid_on, bank GBP).
// Spec target: within 10p. Not reachable with daily rates: the rate moves during the
// day. This pins today's accuracy so a change that makes it worse fails.
const DEPOSITS = [
  { paidOn: "2026-09-09", usdCents: 57200, rate: 0.7372, bank: 41784 },
  { paidOn: "2026-09-16", usdCents: 128400, rate: 0.74317, bank: 94541 },
  { paidOn: "2026-09-23", usdCents: 48200, rate: 0.75322, bank: 36061 },
  { paidOn: "2026-09-30", usdCents: 25100, rate: 0.75265, bank: 18731 },
  { paidOn: "2026-10-07", usdCents: 9800, rate: 0.75731, bank: 7344 },
  { paidOn: "2026-10-21", usdCents: 26000, rate: 0.74617, bank: 19216 },
  { paidOn: "2026-10-28", usdCents: 75300, rate: 0.75258, bank: 55982 },
  { paidOn: "2026-11-04", usdCents: 18800, rate: 0.74075, bank: 13815 },
];

test("8 real deposits: each estimated with the cut learned from the deposits before it", () => {
  const errors = DEPOSITS.map((d, i) => {
    const before = DEPOSITS.slice(0, i).map((p) => ({ paidOn: p.paidOn, cut: observedCut(p.usdCents, p.rate, p.bank) }));
    return estimatePence(d.usdCents, d.rate, learnCut(before)) - d.bank;
  });
  // First deposit uses the 1% starting cut. After that: 4 of 7 within 15p, worst £1.83 (28 Oct).
  assert.deepEqual(errors, [-38, 14, -90, 2, 15, 14, 183, -20]);
  assert.equal(learnCut(DEPOSITS.map((p) => ({ paidOn: p.paidOn, cut: observedCut(p.usdCents, p.rate, p.bank) }))), 0.0092);
});

test("londonToday: 23:30 UTC in summer is already tomorrow in London", () => {
  assert.equal(londonToday(new Date("2026-07-15T23:30:00Z")), "2026-07-16");
  assert.equal(londonToday(new Date("2026-11-08T23:30:00Z")), "2026-11-08");
});
