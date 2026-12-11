// Rate APIs. Both are free and need no key.
//   Frankfurter: ECB reference rates, published once per ECB working day (~16:00 CET).
//   Coinbase: public exchange rates, updated continuously; used for the hourly live rate.

import type { Rate } from "./estimate.ts";
import type { RateSource } from "./refresh.ts";

const FRANKFURTER = "https://api.frankfurter.dev/v1";
const COINBASE = "https://api.coinbase.com/v2/exchange-rates?currency=USD";

/** Frankfurter time-series body → rates. */
export function parseFrankfurterSeries(body: unknown): Rate[] {
  const rates = (body as { rates?: Record<string, { GBP?: number }> })?.rates;
  if (!rates || typeof rates !== "object") throw new Error("Frankfurter: no rates in response");
  return Object.entries(rates)
    .filter(([, v]) => typeof v?.GBP === "number" && v.GBP > 0)
    .map(([date, v]) => ({ date, usdGbp: v.GBP! }))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/** Coinbase body → USD→GBP, or null if it looks wrong. */
export function parseCoinbase(body: unknown): number | null {
  const raw = (body as { data?: { rates?: { GBP?: string } } })?.data?.rates?.GBP;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0.3 && n < 3 ? Math.round(n * 1e6) / 1e6 : null;
}

async function getJson(url: string, fetchFn: typeof fetch): Promise<unknown> {
  const res = await fetchFn(url, { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

export function httpRateSource(fetchFn: typeof fetch = fetch): RateSource {
  return {
    async ecb(fromDate, toDate) {
      return parseFrankfurterSeries(await getJson(`${FRANKFURTER}/${fromDate}..${toDate}?base=USD&symbols=GBP`, fetchFn));
    },
    async live() {
      const usdGbp = parseCoinbase(await getJson(COINBASE, fetchFn));
      return usdGbp == null ? null : { usdGbp, source: "coinbase" };
    },
  };
}
