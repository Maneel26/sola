// Sample data for ?demo in development; never in a production build.
//   ?demo        made-up sample payouts, plus a $326 payout on its way
//   ?demo=first  one payout landed, nothing confirmed yet (the first payout check)
//   ?demo=new    nothing yet (Connect Gmail, then First day)
import type { HomeData } from "./data.ts";
import type { Payout } from "./money.ts";

const landed = (paid: string, land: string, usd: number, rate: number, actual: number): Payout => ({
  id: `${paid}-${usd}`, usd_cents: usd, paid_on: paid, expected_land_on: land, market_rate: rate, rate_final: true,
  estimated_gbp_pence: null, actual_gbp_pence: actual, status: "landed",
});

const today = new Date();
const iso = (d: Date) => d.toISOString().slice(0, 10);
const plus = (n: number) => iso(new Date(today.getTime() + n * 864e5));

const FULL: HomeData = {
  userId: "demo-user",
  name: "Alex",
  payouts: [
    landed("2026-09-09", "2026-09-11", 50000, 0.7372, 36522),
    landed("2026-09-16", "2026-09-18", 82500, 0.74317, 60747),
    landed("2026-09-23", "2026-09-25", 30000, 0.75322, 22388),
    landed("2026-09-30", "2026-10-02", 41000, 0.75265, 30577),
    landed("2026-10-07", "2026-10-09", 12000, 0.75731, 8997),
    landed("2026-10-21", "2026-10-23", 35000, 0.74617, 25876),
    landed("2026-10-28", "2026-10-30", 60000, 0.75258, 44741),
    landed("2026-11-04", "2026-11-06", 22000, 0.74075, 16167),
    {
      id: "demo-way", usd_cents: 32600, paid_on: plus(-1), expected_land_on: plus(1), market_rate: 0.7487, rate_final: true,
      estimated_gbp_pence: 24183, actual_gbp_pence: null, status: "on_its_way",
    },
  ],
  live: { usdGbp: 0.7488, fetchedAt: new Date(today.getTime() - 20 * 60e3).toISOString() },
  prevClose: 0.7471,
  cut: 0.0092,
  cutConfirmedAt: "2026-11-09T00:25:00Z",
  notifyOnWay: true,
  notifyLanded: true,
  signedInAs: "you@example.com",
  failedEmails: [],
  gmail: { address: "you@gmail.com", key: "demo-key-0000", lastEmailAt: "2026-11-08T21:21:32Z", emailCount: 8 },
};

export function demo(kind: string | null): HomeData {
  // ?demo=edge: an unreadable email, a stale cut with a fresh unconfirmed deposit (monthly check)
  if (kind === "edge") {
    return {
      ...FULL,
      cutConfirmedAt: "2026-09-01T00:00:00Z",
      failedEmails: [{ id: "bad-1", receivedAt: plus(-1) + "T17:40:00Z", subject: "Payout Notification from Mercor" }],
      payouts: [...FULL.payouts.filter((p) => p.id !== "demo-way"), {
        id: "fresh", usd_cents: 32600, paid_on: plus(-4), expected_land_on: plus(-2), market_rate: 0.7487, rate_final: true,
        estimated_gbp_pence: 24183, actual_gbp_pence: null, status: "landed",
      }],
    };
  }
  if (kind === "new") return { ...FULL, payouts: [], gmail: { ...FULL.gmail, lastEmailAt: null, emailCount: 0 } };
  if (kind === "first") {
    return {
      ...FULL,
      cut: 0.01,
      payouts: [{
        id: "first", usd_cents: 18800, paid_on: plus(-3), expected_land_on: plus(-1), market_rate: 0.74075, rate_final: true,
        estimated_gbp_pence: 13787, actual_gbp_pence: null, status: "landed",
      }],
      gmail: { ...FULL.gmail, emailCount: 1 },
    };
  }
  return FULL;
}

/** A made-up but plausible rate history for ?demo (weekdays, a gentle wave around 0.745). */
export function demoRates(from: string) {
  const out: { date: string; usdGbp: number }[] = [];
  for (let t = Date.parse(`${from}T12:00:00Z`), i = 0; t <= today.getTime(); t += 864e5, i++) {
    const d = new Date(t);
    if (d.getUTCDay() === 0 || d.getUTCDay() === 6) continue;
    out.push({ date: iso(d), usdGbp: Math.round((0.745 + 0.009 * Math.sin(i / 23) - 0.004 * Math.cos(i / 9)) * 1e5) / 1e5 });
  }
  return out;
}
