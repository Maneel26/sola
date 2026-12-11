// Pounds estimates for Mercor payouts. Pure TypeScript (no Node or Deno APIs), so it
// runs in Node tests and in the Supabase Edge Functions.
//
//   estimate (pence) = usd_cents × market_rate × (1 − stripe_cut)
//
// market_rate is the ECB USD→GBP reference rate (via Frankfurter) on paid_on, or the
// previous ECB working day's when paid_on has none (weekend, ECB holiday). Tested on
// all 8 bank deposits from 9 Sep to 4 Nov 2026: implied cuts spread 0.15%, typical
// error ~15p, worst £1.82 (28 Oct). The next-day rate fitted the first two deposits
// better but all 8 worse (worst £2.62). What's left is the rate moving during the
// day: the ECB fixes once at 14:15 CET, Stripe converts at another moment. The
// hourly live rates saved from 8 Nov 2026 can test an intraday rule later.
export type RateDay = "paid_on" | "next_ecb_day";
export const RATE_DAY: RateDay = "paid_on";
export const DEFAULT_CUT = 0.01; // before any payout is confirmed
export const CUT_WINDOW = 6; // learn from the last 6 bank deposits

// England & Wales bank holidays, from https://www.gov.uk/bank-holidays.json (8 Nov 2026).
// Refresh this list before the end of 2028.
export const UK_BANK_HOLIDAYS = new Set([
  "2026-01-01", "2026-04-03", "2026-04-06", "2026-05-04", "2026-05-25", "2026-08-31", "2026-12-25", "2026-12-28",
  "2027-01-01", "2027-03-26", "2027-03-29", "2027-05-03", "2027-05-31", "2027-08-30", "2027-12-27", "2027-12-28",
  "2028-01-03", "2028-04-14", "2028-04-17", "2028-05-01", "2028-05-29", "2028-08-28", "2028-12-25", "2028-12-26",
]);

export type Rate = { date: string; usdGbp: number }; // an ECB working day's rate

/** YYYY-MM-DD plus n calendar days (dates are treated as plain calendar dates, in UTC). */
export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function isUkWorkingDay(date: string): boolean {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
  return dow !== 0 && dow !== 6 && !UK_BANK_HOLIDAYS.has(date);
}

export function addUkWorkingDays(date: string, n: number): string {
  let d = date;
  for (let left = n; left > 0; ) {
    d = addDays(d, 1);
    if (isUkWorkingDay(d)) left--;
  }
  return d;
}

/**
 * paid_on + the learned delay in UK working days, never later than Mercor's promised
 * maximum ("within 3–5 business days").
 */
export function expectedLandOn(paidOn: string, delayDays: number, promisedMaxDays: number | null): string {
  const days = promisedMaxDays == null ? delayDays : Math.min(delayDays, promisedMaxDays);
  return addUkWorkingDays(paidOn, days);
}

/**
 * The rate to use for a payout. `final` is false while the ECB rate for the chosen
 * day isn't published yet: the estimate then uses the newest rate and is redone
 * hourly until the real one arrives.
 */
export function pickRate(rates: Rate[], paidOn: string, rule: RateDay = RATE_DAY): { rate: Rate; final: boolean } | null {
  if (rates.length === 0) return null;
  const sorted = [...rates].sort((a, b) => a.date.localeCompare(b.date));
  if (rule === "next_ecb_day") {
    const next = sorted.find((r) => r.date > paidOn);
    if (next) return { rate: next, final: true };
  } else {
    const same = sorted.find((r) => r.date === paidOn);
    if (same) return { rate: same, final: true };
    // Weekend or ECB holiday: the previous working day's rate, once a later day exists.
    const before = sorted.filter((r) => r.date < paidOn).at(-1);
    if (before && sorted.some((r) => r.date > paidOn)) return { rate: before, final: true };
  }
  return { rate: sorted.at(-1)!, final: false };
}

/** Whole pence. A cent times a USD→GBP rate is pence. */
export function estimatePence(usdCents: number, rate: number, cut: number): number {
  return Math.round(usdCents * rate * (1 - cut));
}

/** Pence the payout was worth at the market rate, before Stripe's cut. */
export function marketPence(usdCents: number, rate: number): number {
  return Math.round(usdCents * rate);
}

/** One confirmed payout's cut: 1 − actual ÷ (USD × market rate). */
export function observedCut(usdCents: number, rate: number, actualPence: number): number {
  return 1 - actualPence / (usdCents * rate);
}

/**
 * Stripe pays all of a day's Mercor payouts as one bank deposit (16 and 23 Sep 2026
 * each had two), so cuts are learned per deposit: payouts confirmed for the same
 * paid_on are added up into one observation. Same paid_on means the same rate.
 */
export function depositObservations(
  confirmed: { paidOn: string; usdCents: number; rate: number; actualPence: number }[],
): { paidOn: string; cut: number }[] {
  const byDay = new Map<string, { usdCents: number; rate: number; actualPence: number }>();
  for (const c of confirmed) {
    const d = byDay.get(c.paidOn) ?? { usdCents: 0, rate: c.rate, actualPence: 0 };
    d.usdCents += c.usdCents;
    d.actualPence += c.actualPence;
    byDay.set(c.paidOn, d);
  }
  return [...byDay].map(([paidOn, d]) => ({ paidOn, cut: observedCut(d.usdCents, d.rate, d.actualPence) }));
}

/**
 * The learned cut: average of the newest CUT_WINDOW observations, rounded to 4
 * places (the users.stripe_cut column). DEFAULT_CUT with no observations.
 */
export function learnCut(observations: { paidOn: string; cut: number }[]): number {
  const recent = [...observations].sort((a, b) => b.paidOn.localeCompare(a.paidOn)).slice(0, CUT_WINDOW);
  if (recent.length === 0) return DEFAULT_CUT;
  const avg = recent.reduce((s, o) => s + o.cut, 0) / recent.length;
  return Math.round(avg * 10_000) / 10_000;
}

/** Today's date in Europe/London. */
export function londonToday(now: Date): string {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
  const v = (t: string) => p.find((x) => x.type === t)?.value;
  return `${v("year")}-${v("month")}-${v("day")}`;
}
