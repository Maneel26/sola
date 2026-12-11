import type { HomeData } from "../lib/data.ts";
import { Back } from "../components/Back.tsx";
import { depositFor, formatPounds, formatUsd, keptPence, landLabel, londonNow, poundsPence, shortDate, splitPounds, type Deposit } from "../lib/money.ts";
import { yourRate } from "../lib/insights.ts";

/** One payout explained (spec: Payout detail). */
export function PayoutDetail({ data, id, onBack, onCorrect }: {
  data: HomeData;
  id: string;
  onBack: () => void;
  onCorrect: (d: Deposit) => void;
}) {
  const p = data.payouts.find((x) => x.id === id);
  if (!p) return null;
  const today = londonNow(new Date()).date;
  const land = p.expected_land_on ?? p.paid_on;
  const landed = p.status === "landed";
  const pounds = poundsPence(p);
  const kept = keptPence(p);
  const market = p.market_rate == null ? null : Math.round(p.usd_cents * p.market_rate);
  const rate = yourRate(p);
  const { whole, frac } = splitPounds(pounds ?? 0);
  const deposit = depositFor(data.payouts, p.paid_on);
  const others = deposit.payouts.filter((x) => x.id !== p.id);

  return (
    <main className="screen grey safe-top">
      <div className="hero">
      <div className="top"><Back light onClick={onBack} /><span style={{ fontSize: 15, fontWeight: 600, color: "#fff" }}>Payout</span><span style={{ width: 40 }} /></div>
      <div className="bal" style={{ paddingTop: 28 }}>
        <span className="lbl">{landed ? (p.actual_gbp_pence != null ? `Landed ${shortDate(land)}` : `Should have landed ${shortDate(land)}`) : landLabel(land, today)}</span>
        <div className="amt money" aria-label={pounds == null ? "Not estimated yet" : formatPounds(pounds)}>
          <span className="c">{p.actual_gbp_pence == null ? "~£" : "£"}</span><span className="w">{pounds == null ? "…" : whole}</span><span className="p">{pounds == null ? "" : frac}</span>
        </div>
        <span className="chip money">from {formatUsd(p.usd_cents)} · Mercor</span>
      </div>
      </div>
      <div className="sheet st" style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        <div className="card" style={{ gap: 10, "--i": 0 } as React.CSSProperties}>
          <div className="line">
            <span className="s" />
            <span className={landed ? "f" : "f"} style={{ flex: 1 }} />
            <span className="marker" style={{ width: 22, height: 22, boxShadow: "none", animation: landed ? "none" : undefined, background: landed ? "var(--accent)" : "var(--white)", border: landed ? "none" : "2px solid var(--accent)" }}>
              {landed && <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.2l2.3 2.3L9.5 3.5" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between" }}>
            <div className="grow" style={{ flex: "none" }}><b style={{ fontSize: 15 }}>Paid</b><span className="t13">{shortDate(p.paid_on)}</span></div>
            <div className="grow" style={{ flex: "none", alignItems: "flex-end" }}><b style={{ fontSize: 15 }}>{landed ? "Landed" : "Lands"}</b><span className="t13">{shortDate(land)}</span></div>
          </div>
        </div>
        <dl className="facts" style={{ "--i": 1 } as React.CSSProperties}>
          <div><dt>Worth at market rate</dt><dd className="money">{market == null ? "Not known yet" : formatPounds(market)}</dd></div>
          {p.market_rate != null && <div><dt>Market rate{p.rate_final ? "" : " (provisional)"}</dt><dd className="money">$1 = £{p.market_rate.toFixed(4)}</dd></div>}
          {rate != null && <div><dt>Your rate</dt><dd className="money">$1 = £{rate.toFixed(4)}</dd></div>}
          {kept != null && market != null && (
            <div><dt>Kept by Stripe</dt><dd className="money" style={{ color: "var(--bad)" }}>{formatPounds(kept)} · {((kept / market) * 100).toFixed(2)}%</dd></div>
          )}
        </dl>
        <div className="est" style={{ "--i": 2 } as React.CSSProperties}>
          <span>
            {p.actual_gbp_pence != null ? "Confirmed by you." : `Estimate, from your usual ${(data.cut * 100).toFixed(2)}% cut.`}
            {others.length > 0 && ` Paid together with ${others.map((o) => formatUsd(o.usd_cents)).join(" and ")} as one deposit.`}
          </span>
          {landed && (
            <button className="linkbtn" onClick={() => onCorrect(deposit)}>
              {p.actual_gbp_pence == null ? "Confirm amount" : "Wrong amount?"}
            </button>
          )}
        </div>
      </div>
    </main>
  );
}
