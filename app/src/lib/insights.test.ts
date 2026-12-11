import { test } from "node:test";
import assert from "node:assert/strict";
import { groupByMonth, keptIn, monthBars, rangeStart, rateTrend, sameThousandDiff, yourRate } from "./insights.ts";
import type { Payout } from "./money.ts";

const p = (paid: string, land: string, usd: number, rate: number, actual: number | null, opts: Partial<Payout> = {}): Payout => ({
  id: `${paid}-${usd}`, usd_cents: usd, paid_on: paid, expected_land_on: land, market_rate: rate, rate_final: true,
  estimated_gbp_pence: null, actual_gbp_pence: actual, status: "landed", ...opts,
});

// Real rows on 9 Nov 2026.
const REAL: Payout[] = [
  p("2026-09-09", "2026-09-11", 57200, 0.7372, 41784),
  p("2026-09-16", "2026-09-18", 103800, 0.74317, 76428),
  p("2026-09-16", "2026-09-18", 24600, 0.74317, 18113),
  p("2026-09-23", "2026-09-25", 32000, 0.75322, 23941),
  p("2026-09-23", "2026-09-25", 16200, 0.75322, 12120),
  p("2026-09-30", "2026-10-02", 25100, 0.75265, 18731),
  p("2026-10-07", "2026-10-09", 9800, 0.75731, 7344),
  p("2026-10-21", "2026-10-23", 26000, 0.74617, 19216),
  p("2026-10-28", "2026-10-30", 75300, 0.75258, 55982),
  p("2026-11-04", "2026-11-06", 18800, 0.74075, 13815),
];
const TODAY = "2026-11-09";

test("money in by month: Sep, Oct, Nov; September is best", () => {
  const { bars, best, early } = monthBars(REAL, TODAY);
  assert.deepEqual(bars.map((b) => [b.label, b.pence]), [["Sep", 172386], ["Oct", 101273], ["Nov", 13815]]);
  assert.equal(best?.label, "Sep");
  assert.equal(early, false);
  assert.equal(bars.reduce((s, b) => s + b.pence, 0), 287474);
});

test("early insights: dashed months fill up to three", () => {
  const { bars, early } = monthBars([REAL[9]], TODAY);
  assert.equal(early, true);
  assert.deepEqual(bars.map((b) => [b.label, b.placeholder]), [["Nov", false], ["Dec", true], ["Jan", true]]);
  assert.deepEqual(monthBars([], TODAY).bars.map((b) => b.label), ["Nov", "Dec", "Jan"]);
});

test("ranges", () => {
  assert.equal(rangeStart("year", TODAY), "2026-04-06");
  assert.equal(rangeStart("month", TODAY), "2026-11-01");
});

test("rate trend since a date, and what it means for $1,000", () => {
  const rates = [
    { date: "2026-04-01", usdGbp: 0.75065 }, { date: "2026-04-06", usdGbp: 0.7550 }, { date: "2026-07-01", usdGbp: 0.73 },
    { date: "2026-11-06", usdGbp: 0.74711 },
  ];
  const t = rateTrend(rates, "2026-04-06")!;
  assert.equal(t.first.date, "2026-04-06");
  assert.equal(t.last.usdGbp, 0.74711);
  assert.equal(t.changePct.toFixed(2), "-1.05");
  assert.equal(t.points.length, 3);
  assert.equal(sameThousandDiff(0.755, 0.74711, 0.0092), -782); // about £7.82 less
  assert.equal(rateTrend(rates.slice(0, 1), "2026-04-01"), null);
});

test("kept by Stripe per £100", () => {
  const k = keptIn(REAL, "2026-04-06", TODAY);
  assert.equal(k.keptPence, 2731);
  assert.equal(k.poundsPence, 287474);
  assert.equal(k.per100Pence, 95); // about 95p of every £100
  assert.deepEqual(keptIn(REAL, "2026-11-01", TODAY), { keptPence: 111, poundsPence: 13815, per100Pence: 80 });
});

test("all payouts by month with totals, on its way first", () => {
  const way = p("2026-11-11", "2026-11-13", 32600, 0.7461, null, { status: "on_its_way", estimated_gbp_pence: 24086 });
  const g = groupByMonth([...REAL, way]);
  assert.deepEqual(g.map((x) => [x.title, x.totalPence, x.payouts.length]), [
    ["On its way", 24086, 1], ["November 2026", 13815, 1], ["October 2026", 101273, 4], ["September 2026", 172386, 5],
  ]);
  assert.equal(g[3].payouts[0].usd_cents, 32000); // 25 Sep first, larger payout of the day first
});

test("your rate after Stripe", () => {
  assert.equal(yourRate(REAL[9])!.toFixed(4), "0.7348");
});
