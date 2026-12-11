import { formatPounds, formatUsd, keptPence, poundsPence, shortDate, tileDate, type Payout } from "../lib/money.ts";

/** One payout in a list: date tile, pounds, dollars, and what Stripe kept. */
export function PayoutRow({ p, highlight, pop, onTap }: { p: Payout; highlight?: boolean; pop?: boolean; onTap: () => void }) {
  const land = p.expected_land_on ?? p.paid_on;
  const pounds = poundsPence(p);
  const kept = keptPence(p);
  const { day, month } = tileDate(land);
  const way = p.status === "on_its_way";
  return (
    <button className="row" onClick={onTap} aria-label={`${shortDate(land)}: ${pounds == null ? "" : formatPounds(pounds)} from ${formatUsd(p.usd_cents)}${way ? ", on its way" : ""}`}>
      <span className={`${way ? "tile pend" : highlight ? "tile hi" : "tile"}${pop ? " pop" : ""}`}><b>{day}</b><i>{month}</i></span>
      <span className="grow">
        <span className="t17 money" style={way ? { color: "var(--accent)" } : undefined}>
          {pounds == null ? "…" : `${p.actual_gbp_pence == null ? "~" : ""}${formatPounds(pounds)}`}
        </span>
        <span className="t13">from {formatUsd(p.usd_cents)} · {way ? "on its way" : "Mercor"}</span>
      </span>
      {!way && (p.actual_gbp_pence == null
        ? <span className="pill" style={{ background: "var(--accent-tint)" }}>Confirm</span>
        : kept != null && <span className="t13b money">−{formatPounds(kept)}</span>)}
    </button>
  );
}
