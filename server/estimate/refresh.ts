// Brings every payout's rate, estimate, land date and status up to date, and learns
// Stripe's cut from confirmed payouts. Runs hourly (rates-job) and right after a new
// payout arrives (inbound-email). Idempotent: running it twice changes nothing.
// Web-standard TypeScript; the database and rate APIs are passed in.

import {
  addDays, depositObservations, estimatePence, expectedLandOn, learnCut, londonToday, pickRate, type Rate,
} from "./estimate.ts";

export type PayoutState = {
  id: string;
  user_id: string;
  usd_cents: number;
  paid_on: string;
  promised_max_days: number | null;
  market_rate: number | null;
  market_rate_date: string | null;
  rate_final: boolean;
  estimated_gbp_pence: number | null;
  actual_gbp_pence: number | null;
  expected_land_on: string | null;
  status: "on_its_way" | "landed";
};
export type UserState = { id: string; stripe_cut: number; land_delay_days: number };
export type PayoutPatch = Partial<Omit<PayoutState, "id" | "user_id" | "usd_cents" | "paid_on" | "promised_max_days" | "actual_gbp_pence">>;

export interface EstimateStore {
  users(): Promise<UserState[]>;
  payouts(userId: string): Promise<PayoutState[]>;
  rates(fromDate: string): Promise<Rate[]>;
  saveRates(rates: Rate[]): Promise<void>;
  updatePayout(id: string, patch: PayoutPatch): Promise<void>;
  updateUser(id: string, patch: { stripe_cut: number }): Promise<void>;
  saveLiveRate(rate: { usdGbp: number; source: string }): Promise<void>;
}

export interface RateSource {
  ecb(fromDate: string, toDate: string): Promise<Rate[]>;
  live(): Promise<{ usdGbp: number; source: string } | null>;
}

export type RefreshSummary = {
  today: string;
  payoutsChecked: number;
  payoutsUpdated: number;
  cuts: Record<string, number>;
  ecbRatesFetched: number;
  ecbError: string | null;
  live: number | null;
  liveError: string | null;
};

export async function refreshEstimates(
  store: EstimateStore,
  source: RateSource,
  now: Date,
  opts: { live?: boolean } = {},
): Promise<RefreshSummary> {
  const today = londonToday(now);
  const summary: RefreshSummary = {
    today, payoutsChecked: 0, payoutsUpdated: 0, cuts: {}, ecbRatesFetched: 0, ecbError: null, live: null, liveError: null,
  };

  const users = await store.users();
  const byUser = await Promise.all(users.map(async (u) => ({ user: u, payouts: await store.payouts(u.id) })));

  // Fetch ECB rates from a week before the oldest payout whose rate isn't final.
  const needRate = byUser.flatMap((x) => x.payouts).filter((p) => !p.rate_final).map((p) => p.paid_on).sort();
  // The hourly run (live: true) also keeps the last week of ECB rates, for the
  // Insights rate chart; otherwise only payouts without a final rate need fetching.
  const starts = [needRate.length > 0 ? addDays(needRate[0], -7) : null, opts.live ? addDays(today, -7) : null]
    .filter((d): d is string => d != null)
    .sort();
  let rates: Rate[] = [];
  if (starts.length > 0) {
    const from = starts[0];
    try {
      const fetched = await source.ecb(from, today);
      await store.saveRates(fetched);
      summary.ecbRatesFetched = fetched.length;
    } catch (e) {
      summary.ecbError = e instanceof Error ? e.message : String(e); // carry on with cached rates
    }
    rates = await store.rates(from);
  }

  for (const { user, payouts } of byUser) {
    // 1. Rates.
    const work = payouts.map((p) => ({ before: p, now: { ...p } }));
    for (const w of work) {
      if (w.now.rate_final) continue;
      const pick = pickRate(rates, w.now.paid_on);
      if (!pick) continue;
      w.now.market_rate = pick.rate.usdGbp;
      w.now.market_rate_date = pick.rate.date;
      w.now.rate_final = pick.final;
    }

    // 2. Learn the cut from confirmed payouts, one observation per bank deposit
    //    (kept as it is until one is confirmed).
    const observations = depositObservations(
      work
        .filter((w) => w.now.actual_gbp_pence != null && w.now.market_rate != null && w.now.rate_final)
        .map((w) => ({ paidOn: w.now.paid_on, usdCents: w.now.usd_cents, rate: w.now.market_rate!, actualPence: w.now.actual_gbp_pence! })),
    );
    const cut = observations.length > 0 ? learnCut(observations) : user.stripe_cut;
    if (cut !== user.stripe_cut) await store.updateUser(user.id, { stripe_cut: cut });
    summary.cuts[user.id] = cut;

    // 3. Estimate (unconfirmed only; a confirmed payout keeps the estimate it had),
    //    land date and status.
    for (const w of work) {
      summary.payoutsChecked++;
      const p = w.now;
      if (p.actual_gbp_pence == null && p.market_rate != null) {
        p.estimated_gbp_pence = estimatePence(p.usd_cents, p.market_rate, cut);
      }
      p.expected_land_on = expectedLandOn(p.paid_on, user.land_delay_days, p.promised_max_days);
      p.status = p.actual_gbp_pence != null || today >= p.expected_land_on ? "landed" : "on_its_way";

      const patch: PayoutPatch = {};
      for (const k of ["market_rate", "market_rate_date", "rate_final", "estimated_gbp_pence", "expected_land_on", "status"] as const) {
        if (p[k] !== w.before[k]) (patch as Record<string, unknown>)[k] = p[k];
      }
      if (Object.keys(patch).length > 0) {
        await store.updatePayout(p.id, patch);
        summary.payoutsUpdated++;
      }
    }
  }

  if (opts.live) {
    try {
      const live = await source.live();
      if (live) {
        await store.saveLiveRate(live);
        summary.live = live.usdGbp;
      }
    } catch (e) {
      summary.liveError = e instanceof Error ? e.message : String(e); // the pill shows the last saved rate as stale
    }
  }
  return summary;
}
