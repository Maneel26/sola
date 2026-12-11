// Insights and All payouts, worked out from payouts and daily ECB rates. Pure, tested.
import { keptPence, poundsPence, taxYearStart, type Payout } from "./money.ts";

export type Rate = { date: string; usdGbp: number };
export type Range = "month" | "year";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthLabel = (ym: string) => MONTHS[Number(ym.slice(5, 7)) - 1];
export const monthName = (ym: string) => MONTHS_LONG[Number(ym.slice(5, 7)) - 1];

const nextMonth = (ym: string) => {
  const [y, m] = ym.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};

/** Start of the range: 6 April for the tax year, the 1st for this month. */
export const rangeStart = (range: Range, today: string) => (range === "year" ? taxYearStart(today) : `${today.slice(0, 7)}-01`);

/** Landed payouts in a range, by land date (the same set as Home's total). */
export const landedIn = (payouts: Payout[], from: string, today: string) =>
  payouts.filter((p) => p.status === "landed" && p.expected_land_on != null && p.expected_land_on >= from && p.expected_land_on <= today && poundsPence(p) != null);

export type MonthBar = { month: string; label: string; pence: number; placeholder: boolean };

/**
 * Money in by month, from the later of 6 April and the first payout's month to now.
 * With fewer than 3 months so far, dashed placeholder months follow (spec: early insights).
 */
export function monthBars(payouts: Payout[], today: string): { bars: MonthBar[]; best: MonthBar | null; early: boolean } {
  const start = taxYearStart(today);
  const landed = landedIn(payouts, start, today);
  const thisMonth = today.slice(0, 7);
  const firstMonth = landed.map((p) => p.expected_land_on!.slice(0, 7)).sort()[0] ?? thisMonth;
  const bars: MonthBar[] = [];
  for (let m = firstMonth < start.slice(0, 7) ? start.slice(0, 7) : firstMonth; m <= thisMonth; m = nextMonth(m)) {
    const pence = landed.filter((p) => p.expected_land_on!.startsWith(m)).reduce((s, p) => s + poundsPence(p)!, 0);
    bars.push({ month: m, label: monthLabel(m), pence, placeholder: false });
  }
  const early = bars.length < 3;
  for (let m = nextMonth(thisMonth); bars.length < 3; m = nextMonth(m)) bars.push({ month: m, label: monthLabel(m), pence: 0, placeholder: true });
  const real = bars.filter((b) => !b.placeholder && b.pence > 0);
  const best = real.length ? real.reduce((a, b) => (b.pence > a.pence ? b : a)) : null;
  return { bars, best, early };
}

/** Rate since the start of the range: first and latest ECB rate, change, and a line to draw. */
export function rateTrend(rates: Rate[], from: string) {
  const inRange = [...rates].filter((r) => r.date >= from).sort((a, b) => a.date.localeCompare(b.date));
  if (inRange.length < 2) return null;
  const first = inRange[0];
  const last = inRange.at(-1)!;
  // About 40 points is plenty for a phone-width line.
  const step = Math.max(1, Math.ceil(inRange.length / 40));
  const points = inRange.filter((_, i) => i % step === 0 || i === inRange.length - 1);
  return { first, last, changePct: ((last.usdGbp - first.usdGbp) / first.usdGbp) * 100, points };
}

/** "The same $1,000 lands about £x more/less than in April": pence, after Stripe's cut. */
export const sameThousandDiff = (first: number, last: number, cut: number) => Math.round(100000 * (last - first) * (1 - cut));

/** What Stripe kept in a range, and per £100 that reached the bank. */
export function keptIn(payouts: Payout[], from: string, today: string) {
  const landed = landedIn(payouts, from, today).filter((p) => p.market_rate != null);
  const kept = landed.reduce((s, p) => s + keptPence(p)!, 0);
  const pounds = landed.reduce((s, p) => s + poundsPence(p)!, 0);
  return { keptPence: kept, poundsPence: pounds, per100Pence: pounds > 0 ? Math.round((kept / pounds) * 10000) : null };
}

export type MonthGroup = { key: string; title: string; totalPence: number; payouts: Payout[] };

/** All payouts: on its way first, then landed ones by land month, newest first. */
export function groupByMonth(payouts: Payout[]): MonthGroup[] {
  const groups: MonthGroup[] = [];
  const way = payouts.filter((p) => p.status === "on_its_way").sort((a, b) => b.paid_on.localeCompare(a.paid_on));
  if (way.length) groups.push({ key: "way", title: "On its way", totalPence: way.reduce((s, p) => s + (poundsPence(p) ?? 0), 0), payouts: way });
  const landed = payouts
    .filter((p) => p.status === "landed")
    .sort((a, b) => (b.expected_land_on ?? b.paid_on).localeCompare(a.expected_land_on ?? a.paid_on) || b.usd_cents - a.usd_cents);
  for (const p of landed) {
    const m = (p.expected_land_on ?? p.paid_on).slice(0, 7);
    let g = groups.find((x) => x.key === m);
    if (!g) groups.push((g = { key: m, title: `${monthName(m)} ${m.slice(0, 4)}`, totalPence: 0, payouts: [] }));
    g.payouts.push(p);
    g.totalPence += poundsPence(p) ?? 0;
  }
  return groups;
}

/** Your rate on one payout: pounds per dollar after Stripe. */
export const yourRate = (p: Payout) => {
  const pounds = poundsPence(p);
  return pounds == null ? null : pounds / p.usd_cents;
};
