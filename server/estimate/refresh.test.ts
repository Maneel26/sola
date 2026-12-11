import { test } from "node:test";
import assert from "node:assert/strict";
import { refreshEstimates, type EstimateStore, type PayoutState, type RateSource, type UserState } from "./refresh.ts";
import { parseCoinbase, parseFrankfurterSeries } from "./sources.ts";
import type { Rate } from "./estimate.ts";

const ECB: Rate[] = [
  ["2026-10-21", 0.7471], ["2026-10-22", 0.7489], ["2026-10-26", 0.7492], ["2026-10-27", 0.7503], ["2026-10-28", 0.75258],
  ["2026-10-29", 0.75093], ["2026-10-30", 0.74633], ["2026-11-02", 0.74519], ["2026-11-03", 0.74567], ["2026-11-04", 0.74075],
  ["2026-11-05", 0.74299], ["2026-11-06", 0.74711],
].map(([date, usdGbp]) => ({ date: date as string, usdGbp: usdGbp as number }));

const payout = (id: string, paid_on: string, usd_cents: number, actual: number | null = null): PayoutState => ({
  id, user_id: "u1", usd_cents, paid_on, promised_max_days: 5, market_rate: null, market_rate_date: null, rate_final: false,
  estimated_gbp_pence: null, actual_gbp_pence: actual, expected_land_on: null, status: "on_its_way",
});

function memory(payouts: PayoutState[], user: Partial<UserState> = {}) {
  const u: UserState = { id: "u1", stripe_cut: 0.01, land_delay_days: 2, ...user };
  const saved = new Map<string, number>();
  const live: { usdGbp: number; source: string }[] = [];
  let writes = 0;
  const store: EstimateStore = {
    async users() { return [{ ...u }]; },
    async payouts() { return payouts.map((p) => ({ ...p })); },
    async rates(from) { return [...saved].filter(([d]) => d >= from).map(([date, usdGbp]) => ({ date, usdGbp })); },
    async saveRates(r) { r.forEach((x) => saved.set(x.date, x.usdGbp)); },
    async updatePayout(id, patch) { writes++; Object.assign(payouts.find((p) => p.id === id)!, patch); },
    async updateUser(_, patch) { writes++; Object.assign(u, patch); },
    async saveLiveRate(r) { live.push(r); },
  };
  return { store, user: u, payouts, live, saved, writes: () => writes };
}

const source = (ecb: Rate[] = ECB, live: number | null = 0.7487): RateSource & { calls: string[] } => {
  const calls: string[] = [];
  return {
    calls,
    async ecb(from, to) { calls.push(`${from}..${to}`); return ecb.filter((r) => r.date >= from && r.date <= to); },
    async live() { return live == null ? null : { usdGbp: live, source: "test" }; },
  };
};

const NOW = new Date("2026-11-08T22:00:00Z"); // Sunday evening

test("confirmed payouts teach the cut; others get estimates, land dates and status", async () => {
  const m = memory([payout("oct28", "2026-10-28", 75300, 55982), payout("nov4", "2026-11-04", 18800, 13815), payout("oct21", "2026-10-21", 26000)]);
  const s = await refreshEstimates(m.store, source(), NOW, { live: true });

  assert.equal(m.user.stripe_cut, 0.0101); // 28 Oct 1.21%, 4 Nov 0.80%
  const [oct28, nov4, oct21] = m.payouts;
  assert.deepEqual([oct28.market_rate, oct28.market_rate_date, oct28.rate_final], [0.75258, "2026-10-28", true]);
  assert.equal(oct28.estimated_gbp_pence, null); // confirmed: no estimate made up afterwards
  assert.equal(oct28.expected_land_on, "2026-10-30");
  assert.equal(oct28.status, "landed");
  assert.equal(nov4.expected_land_on, "2026-11-06");
  // Unconfirmed 21 Oct: $260 × 0.7471 (21 Oct) × (1 − 1.01%).
  assert.deepEqual([oct21.market_rate_date, oct21.estimated_gbp_pence, oct21.expected_land_on, oct21.status], ["2026-10-21", 19228, "2026-10-23", "landed"]);
  assert.equal(s.live, 0.7487);
  assert.deepEqual(m.live, [{ usdGbp: 0.7487, source: "test" }]);
});

test("a payout before that day's ECB rate is out: provisional, then final", async () => {
  const m = memory([payout("nov4", "2026-11-04", 18800)]);
  // 4 Nov, 12:00 UTC: the ECB publishes around 15:00 UTC, so only 3 Nov's rate exists.
  await refreshEstimates(m.store, source(ECB.filter((r) => r.date <= "2026-11-03")), new Date("2026-11-04T12:00:00Z"));
  let p = m.payouts[0];
  assert.deepEqual([p.market_rate_date, p.rate_final, p.status, p.expected_land_on], ["2026-11-03", false, "on_its_way", "2026-11-06"]);
  assert.equal(p.estimated_gbp_pence, 13878); // 18800 × 0.74567 × 0.99

  await refreshEstimates(m.store, source(), new Date("2026-11-04T18:00:00Z"));
  p = m.payouts[0];
  assert.deepEqual([p.market_rate_date, p.rate_final, p.status], ["2026-11-04", true, "on_its_way"]);
  assert.equal(p.estimated_gbp_pence, 13787); // 18800 × 0.74075 × 0.99

  await refreshEstimates(m.store, source(), new Date("2026-11-06T08:00:00Z"));
  assert.equal(m.payouts[0].status, "landed");
});

test("running it again changes nothing and fetches no rates", async () => {
  const m = memory([payout("oct28", "2026-10-28", 75300, 55982), payout("oct21", "2026-10-21", 26000)]);
  await refreshEstimates(m.store, source(), NOW);
  const writes = m.writes();
  const src = source();
  const s = await refreshEstimates(m.store, src, NOW);
  assert.equal(m.writes(), writes);
  assert.equal(s.payoutsUpdated, 0);
  assert.deepEqual(src.calls, []); // every rate is final
});

test("no confirmed payouts: keeps the starting 1% cut", async () => {
  const m = memory([payout("oct21", "2026-10-21", 26000)]);
  await refreshEstimates(m.store, source(), NOW);
  assert.equal(m.user.stripe_cut, 0.01);
  assert.equal(m.payouts[0].estimated_gbp_pence, Math.round(26000 * 0.7471 * 0.99));
});

test("ECB down: uses cached rates and reports the error; live rate failure doesn't stop it", async () => {
  const m = memory([payout("oct21", "2026-10-21", 26000)]);
  m.saved.set("2026-10-22", 0.7489);
  const s = await refreshEstimates(m.store, {
    async ecb() { throw new Error("api.frankfurter.dev answered 503"); },
    async live() { throw new Error("coinbase down"); },
  }, NOW, { live: true });
  assert.equal(s.ecbError, "api.frankfurter.dev answered 503");
  assert.equal(s.liveError, "coinbase down");
  assert.equal(m.payouts[0].market_rate, 0.7489);
});

test("parsers", () => {
  assert.deepEqual(parseFrankfurterSeries({ rates: { "2026-11-05": { GBP: 0.74299 }, "2026-11-04": { GBP: 0.74075 } } }),
    [{ date: "2026-11-04", usdGbp: 0.74075 }, { date: "2026-11-05", usdGbp: 0.74299 }]);
  assert.throws(() => parseFrankfurterSeries({ message: "not found" }), /no rates/);
  assert.equal(parseCoinbase({ data: { rates: { GBP: "0.7487405760052655" } } }), 0.748741);
  assert.equal(parseCoinbase({ data: { rates: { GBP: "0" } } }), null);
  assert.equal(parseCoinbase({}), null);
});

test("the hourly run keeps the last week of ECB rates even when no payout needs one", async () => {
  const m = memory([payout("oct28", "2026-10-28", 75300, 55982)]);
  await refreshEstimates(m.store, source(), NOW);
  const src = source();
  await refreshEstimates(m.store, src, NOW, { live: true });
  assert.deepEqual(src.calls, ["2026-11-01..2026-11-08"]);
  assert.ok(m.saved.has("2026-11-06"));
});
