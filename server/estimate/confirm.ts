// Confirming what reached the bank (build step 5: the first payout check and
// "Wrong amount?"). One bank deposit covers every payout Mercor made that day, so
// the amount is split across them in proportion to their dollars.

export type ConfirmTarget = { id: string; usd_cents: number; market_rate: number | null };

const pounds = (pence: number) => `£${(pence / 100).toFixed(2)}`;

/** Pence the deposit was worth at the market rate, or null if a rate isn't known yet. */
export function marketValuePence(payouts: ConfirmTarget[]): number | null {
  if (payouts.length === 0 || payouts.some((p) => p.market_rate == null)) return null;
  return payouts.reduce((s, p) => s + Math.round(p.usd_cents * p.market_rate!), 0);
}

/**
 * A reason to refuse the amount, or null if it's believable: between 10% below and
 * 2% above the market value. Real deposits so far were 0.67%–1.21% below.
 */
export function checkAmount(payouts: ConfirmTarget[], amountPence: number): string | null {
  if (!Number.isInteger(amountPence) || amountPence <= 0) return "Enter the amount that reached your bank.";
  const market = marketValuePence(payouts);
  if (market == null) return "The exchange rate for this payout isn't known yet. Try again in an hour.";
  if (amountPence > market * 1.02) return `That's more than the ${pounds(market)} it was worth at the market rate. Check the amount.`;
  if (amountPence < market * 0.9) return `That's over 10% below the ${pounds(market)} it was worth at the market rate. Check the amount.`;
  return null;
}

/** Split a deposit across its payouts by dollars; the pence always add up exactly. */
export function splitDeposit(payouts: ConfirmTarget[], amountPence: number): { id: string; pence: number }[] {
  const totalUsd = payouts.reduce((s, p) => s + p.usd_cents, 0);
  const raw = payouts.map((p) => ({ id: p.id, exact: (amountPence * p.usd_cents) / totalUsd }));
  const out = raw.map((r) => ({ id: r.id, pence: Math.floor(r.exact) }));
  let left = amountPence - out.reduce((s, o) => s + o.pence, 0);
  // Largest remainder first gets the spare pence.
  const order = raw.map((r, i) => ({ i, rem: r.exact - Math.floor(r.exact) })).sort((a, b) => b.rem - a.rem);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i].pence++;
    left--;
  }
  return out;
}
