// Everything Home shows, worked out from payouts rows. Pure functions, tested in Node.

export type Payout = {
  id: string;
  usd_cents: number;
  paid_on: string; // YYYY-MM-DD
  expected_land_on: string | null;
  market_rate: number | null;
  rate_final: boolean;
  estimated_gbp_pence: number | null;
  actual_gbp_pence: number | null;
  status: "on_its_way" | "landed";
};

/** What a payout counts as: the confirmed bank amount, else Sola's estimate. */
export const poundsPence = (p: Payout): number | null => p.actual_gbp_pence ?? p.estimated_gbp_pence;

/** UK tax year start (6 April) for a London date. */
export function taxYearStart(today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-04-06`;
  return today >= thisYear ? thisYear : `${year - 1}-04-06`;
}

/**
 * "Earned this tax year": payouts that have landed (or should have) since 6 April,
 * by land date. A payout still on its way shows in its own card instead.
 */
export function taxYear(payouts: Payout[], today: string) {
  const start = taxYearStart(today);
  let totalPence = 0;
  let keptPence = 0;
  let count = 0;
  for (const p of payouts) {
    const pounds = poundsPence(p);
    if (p.status !== "landed" || !p.expected_land_on || p.expected_land_on < start || pounds == null) continue;
    totalPence += pounds;
    if (p.market_rate != null) keptPence += Math.round(p.usd_cents * p.market_rate) - pounds;
    count++;
  }
  return { start, totalPence, keptPence, count };
}

export const onItsWay = (payouts: Payout[]) =>
  payouts.filter((p) => p.status === "on_its_way").sort((a, b) => b.paid_on.localeCompare(a.paid_on))[0] ?? null;

export const recent = (payouts: Payout[], n = 3) =>
  payouts
    .filter((p) => p.status === "landed")
    .sort((a, b) => (b.expected_land_on ?? "").localeCompare(a.expected_land_on ?? "") || b.paid_on.localeCompare(a.paid_on))
    .slice(0, n);

/** Pence kept by Stripe on one payout (market value minus pounds), or null. */
export function keptPence(p: Payout): number | null {
  const pounds = poundsPence(p);
  return p.market_rate == null || pounds == null ? null : Math.round(p.usd_cents * p.market_rate) - pounds;
}

const gbp = new Intl.NumberFormat("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatPounds = (pence: number) => `${pence < 0 ? "−" : ""}£${gbp.format(Math.abs(pence) / 100)}`;

/** £2,874.74 → { whole: "2,874", frac: ".74" } for the big hero number. */
export function splitPounds(pence: number) {
  const s = gbp.format(pence / 100);
  const i = s.lastIndexOf(".");
  return { whole: s.slice(0, i), frac: s.slice(i) };
}

/** Mercor's emails give whole dollars (rounded up), so cents are only shown if present. */
export function formatUsd(cents: number) {
  const usd = new Intl.NumberFormat("en-US", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 });
  return `$${usd.format(cents / 100)}`;
}

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const at = (d: string) => new Date(`${d}T12:00:00Z`);

export const dayName = (d: string) => DAYS[at(d).getUTCDay()];
export const shortDate = (d: string) => `${dayName(d)} ${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;
export const tileDate = (d: string) => ({ day: d.slice(8), month: MONTHS[Number(d.slice(5, 7)) - 1].toUpperCase() });

/** "Lands Fri" this week, "Lands Fri 13 Nov" further out, "Landed …" once past. */
export function landLabel(land: string, today: string) {
  const days = (at(land).getTime() - at(today).getTime()) / 864e5;
  if (days < 0) return `Landed ${shortDate(land)}`;
  if (days === 0) return "Lands today";
  if (days === 1) return "Lands tomorrow";
  return days < 7 ? `Lands ${dayName(land)}` : `Lands ${shortDate(land)}`;
}

/** How far along paid_on → land date today is, 0–1, for the On its way line. */
export function journeyProgress(paid: string, land: string, today: string) {
  const total = at(land).getTime() - at(paid).getTime();
  if (total <= 0) return 1;
  return Math.min(1, Math.max(0, (at(today).getTime() - at(paid).getTime()) / total));
}

export function greeting(londonHour: number) {
  return londonHour < 12 ? "Good morning," : londonHour < 18 ? "Good afternoon," : "Good evening,";
}

/** Today's date and hour in Europe/London. */
export function londonNow(now: Date) {
  const p = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  const v = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return { date: `${v("year")}-${v("month")}-${v("day")}`, hour: Number(v("hour")) };
}

/** Percentage change, e.g. 0.39 for +0.39%. */
export const changePct = (now: number, before: number) => ((now - before) / before) * 100;

/** "1h ago" when the live rate is stale (an hour or more old; it's fetched every 15 minutes), else null. */
export function staleLabel(fetchedAt: string, now: Date) {
  const hours = Math.floor((now.getTime() - new Date(fetchedAt).getTime()) / 36e5);
  if (hours < 1) return null;
  return hours < 48 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

/** One bank deposit: Stripe pays all of a day's Mercor payouts together. */
export type Deposit = {
  paidOn: string;
  landOn: string | null;
  payouts: Payout[];
  usdCents: number;
  marketPence: number | null; // worth at the market rate
  estimatePence: number | null;
  actualPence: number | null; // null until confirmed
};

export function depositFor(payouts: Payout[], paidOn: string): Deposit {
  const ps = payouts.filter((p) => p.paid_on === paidOn);
  const sum = (f: (p: Payout) => number | null) => (ps.some((p) => f(p) == null) ? null : ps.reduce((s, p) => s + f(p)!, 0));
  return {
    paidOn,
    landOn: ps.map((p) => p.expected_land_on).filter(Boolean).sort().at(-1) ?? null,
    payouts: ps,
    usdCents: ps.reduce((s, p) => s + p.usd_cents, 0),
    marketPence: sum((p) => (p.market_rate == null ? null : Math.round(p.usd_cents * p.market_rate))),
    estimatePence: sum((p) => p.estimated_gbp_pence ?? p.actual_gbp_pence),
    actualPence: sum((p) => p.actual_gbp_pence),
  };
}

/** The first payout check: something has landed but nothing was ever confirmed. */
export function firstCheck(payouts: Payout[]): Deposit | null {
  if (payouts.some((p) => p.actual_gbp_pence != null)) return null;
  const landed = payouts.filter((p) => p.status === "landed").sort((a, b) => b.paid_on.localeCompare(a.paid_on))[0];
  return landed ? depositFor(payouts, landed.paid_on) : null;
}

/** "£1.57 · 1.13%" kept by Stripe if `pence` landed, or null without a market value. */
export function keptLabel(d: Deposit, pence: number): string | null {
  if (d.marketPence == null || d.marketPence === 0) return null;
  const kept = d.marketPence - pence;
  return `${formatPounds(kept)} · ${((kept / d.marketPence) * 100).toFixed(2)}%`;
}

/** "138.15" or "£138.15" typed by a person → pence, or null if it isn't an amount. */
export function parsePounds(text: string): number | null {
  const clean = text.replace(/[£,\s]/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}

const addDaysIso = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/**
 * Monthly check (spec): the cut was last confirmed over 30 days ago and a deposit
 * landed in the last 7 days without being confirmed → ask about that deposit.
 * Never before the first confirmation (that's the first payout check).
 */
export function monthlyCheck(payouts: Payout[], cutConfirmedAt: string | null, today: string): Deposit | null {
  if (!payouts.some((p) => p.actual_gbp_pence != null)) return null;
  if (cutConfirmedAt && cutConfirmedAt.slice(0, 10) > addDaysIso(today, -30)) return null;
  const weekAgo = addDaysIso(today, -7);
  const candidate = payouts
    .filter((p) => p.status === "landed" && p.actual_gbp_pence == null && p.expected_land_on && p.expected_land_on >= weekAgo && p.expected_land_on <= today)
    .sort((a, b) => b.paid_on.localeCompare(a.paid_on))[0];
  return candidate ? depositFor(payouts, candidate.paid_on) : null;
}

/** Last tax year's total, shown on Home for the first 30 days of a new tax year. */
export function lastTaxYearChip(payouts: Payout[], today: string): number | null {
  const start = taxYearStart(today);
  if (today >= addDaysIso(start, 30)) return null;
  const prevStart = `${Number(start.slice(0, 4)) - 1}${start.slice(4)}`;
  const total = payouts
    .filter((p) => p.status === "landed" && p.expected_land_on && p.expected_land_on >= prevStart && p.expected_land_on < start)
    .reduce((s, p) => s + (poundsPence(p) ?? 0), 0);
  return total > 0 ? total : null;
}

/** Payouts as CSV for Export (oldest first; pounds and dollars as plain numbers). */
export function toCsv(payouts: Payout[]): string {
  const cell = (v: string | number | null) => (v == null ? "" : String(v));
  const rows = [...payouts]
    .sort((a, b) => a.paid_on.localeCompare(b.paid_on) || b.usd_cents - a.usd_cents)
    .map((p) => {
      const pounds = poundsPence(p);
      const kept = keptPence(p);
      return [
        p.paid_on, p.expected_land_on, (p.usd_cents / 100).toFixed(2), p.market_rate?.toFixed(6) ?? null,
        pounds == null ? null : (pounds / 100).toFixed(2), p.actual_gbp_pence == null ? "estimate" : "confirmed",
        kept == null ? null : (kept / 100).toFixed(2), p.status,
      ].map(cell).join(",");
    });
  return ["paid_on,land_date,usd,market_rate_usd_gbp,gbp,gbp_is,kept_by_stripe_gbp,status", ...rows].join("\n") + "\n";
}
