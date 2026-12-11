import { useEffect, useState } from "react";
import { loadRates, type HomeData } from "../lib/data.ts";
import { formatPounds, londonNow, taxYearStart } from "../lib/money.ts";
import { keptIn, landedIn, monthBars, monthName, rangeStart, rateTrend, sameThousandDiff, type Rate, type Range } from "../lib/insights.ts";
import { poundsPence } from "../lib/money.ts";
import { TabBar, type Tab } from "../components/TabBar.tsx";
import { useStill } from "../components/Still.ts";

const i = (n: number) => ({ "--i": n }) as React.CSSProperties;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const sinceLabel = (range: Range, from: string) => (range === "year" ? "April" : `1 ${MONTHS[Number(from.slice(5, 7)) - 1]}`);

/** Smooth line through the points, scaled into a w×h box with a little padding. */
function linePath(points: Rate[], w: number, h: number) {
  const vals = points.map((p) => p.usdGbp);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const span = hi - lo || 1;
  const xy = points.map((p, n) => [8 + (n / (points.length - 1)) * (w - 16), 10 + (1 - (p.usdGbp - lo) / span) * (h - 24)] as const);
  let d = `M${xy[0][0].toFixed(1)} ${xy[0][1].toFixed(1)}`;
  for (let n = 1; n < xy.length; n++) {
    const [x0, y0] = xy[n - 1], [x1, y1] = xy[n];
    const mx = (x0 + x1) / 2;
    d += `C${mx.toFixed(1)} ${y0.toFixed(1)} ${mx.toFixed(1)} ${y1.toFixed(1)} ${x1.toFixed(1)} ${y1.toFixed(1)}`;
  }
  return { d, area: `${d}L${xy.at(-1)![0].toFixed(1)} ${h}L${xy[0][0].toFixed(1)} ${h}Z`, start: xy[0], end: xy.at(-1)! };
}

export function Insights({ data, onTab }: { data: HomeData; onTab: (t: Tab) => void }) {
  const today = londonNow(new Date()).date;
  const [range, setRange] = useState<Range>("year");
  const [rates, setRates] = useState<Rate[] | null>(null);
  const still = useStill();
  const [go, setGo] = useState(still);

  useEffect(() => {
    loadRates(taxYearStart(today)).then(setRates).catch(() => setRates([]));
  }, [today]);
  useEffect(() => {
    const t = requestAnimationFrame(() => setGo(true));
    return () => cancelAnimationFrame(t);
  }, [range, rates]);

  const from = rangeStart(range, today);
  const landed = landedIn(data.payouts, from, today);
  const total = landed.reduce((s, p) => s + poundsPence(p)!, 0);
  const { bars, best, early } = monthBars(data.payouts, today);
  const maxPence = Math.max(1, ...bars.map((b) => b.pence));
  const trend = rates ? rateTrend(rates, from) : null;
  const kept = keptIn(data.payouts, from, today);
  const thisMonth = today.slice(0, 7);

  function switchRange(r: Range) {
    setGo(false);
    setRange(r);
  }

  const line = trend && trend.points.length > 1 ? linePath(trend.points, 297, 90) : null;
  const diff = trend ? sameThousandDiff(trend.first.usdGbp, trend.last.usdGbp, data.cut) : 0;

  return (
    <main className="screen grey safe-top">
      <div className="ins">
        <div className="ins-head">
          <h1>Insights</h1>
          <div className="seg" role="tablist" aria-label="Range">
            <button role="tab" aria-selected={range === "month"} className={range === "month" ? "on" : ""} onClick={() => switchRange("month")}>Month</button>
            <button role="tab" aria-selected={range === "year"} className={range === "year" ? "on" : ""} onClick={() => switchRange("year")}>Tax year</button>
          </div>
        </div>

        <div className="st" key={range} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <section className="icard" style={i(0)} aria-label="Money in">
            <div><div className="ilabel">Money in</div><div className="big money">{formatPounds(total)}</div></div>
            <div className={go ? "bars go" : "bars"} role="img" aria-label={bars.filter((b) => !b.placeholder).map((b) => `${monthName(b.month)} ${formatPounds(b.pence)}`).join(", ")}>
              {bars.map((b, n) => {
                const isBest = best?.month === b.month;
                const now = b.month === thisMonth;
                return (
                  <div key={b.month} className={`${isBest ? "best" : ""} ${b.placeholder ? "ph" : ""} ${range === "month" && now ? "cur" : ""}`}>
                    {isBest && <b className="money">£{Math.round(b.pence / 100).toLocaleString("en-GB")}</b>}
                    <span style={{ height: go ? Math.max(10, (b.pence / maxPence) * 94) : 0, transitionDelay: `${n * 45}ms` }} />
                    {b.label}
                  </div>
                );
              })}
            </div>
            <p>
              {early
                ? "Your trend appears after a month or two of payouts."
                : range === "year"
                  ? `${best ? `${monthName(best.month)} was your best month so far.` : ""}`
                  : `${landed.length} payout${landed.length === 1 ? "" : "s"} landed so far this month.`}
            </p>
          </section>

          <section className="icard" style={i(1)} aria-label="Exchange rate">
            <div>
              <div className="ilabel">Your $1 gets you</div>
              <div style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap" }}>
                <span className="big money">£{(trend?.last.usdGbp ?? data.live?.usdGbp ?? 0).toFixed(2)}</span>
                {trend && Math.abs(trend.changePct) >= 0.05 && (
                  <span className={trend.changePct > 0 ? "delta up" : "delta down"}>
                    {trend.changePct > 0 ? "up" : "down"} {Math.abs(trend.changePct).toFixed(1)}% since {sinceLabel(range, from)}
                  </span>
                )}
              </div>
            </div>
            {rates == null ? (
              <div className="chart-wait" />
            ) : line ? (
              <svg viewBox="0 0 297 90" width="100%" height="90" role="img" aria-label={`Rate from £${trend!.first.usdGbp.toFixed(4)} to £${trend!.last.usdGbp.toFixed(4)}`}>
                <defs><linearGradient id="rg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#5B47FB" stopOpacity=".18" /><stop offset="1" stopColor="#5B47FB" stopOpacity="0" /></linearGradient></defs>
                <path className={go ? "area go" : "area"} d={line.area} fill="url(#rg)" />
                <path className={go ? "curve go" : "curve"} d={line.d} pathLength={1} stroke="#5B47FB" strokeWidth="3" fill="none" strokeLinecap="round" />
                <circle cx={line.start[0]} cy={line.start[1]} r="4" fill="#fff" stroke="#C9C1FF" strokeWidth="2" />
                <circle cx={line.end[0]} cy={line.end[1]} r="5" fill="#5B47FB" stroke="#fff" strokeWidth="2.5" />
              </svg>
            ) : (
              <p>The rate line appears after a couple of days of rates.</p>
            )}
            {trend && (
              <>
                <div className="axis money"><span>{sinceLabel(range, from)} · £{trend.first.usdGbp.toFixed(2)}</span><span className="now">Now · £{trend.last.usdGbp.toFixed(2)}</span></div>
                {Math.abs(diff) >= 50 && (
                  <p>The same $1,000 lands about <b>{formatPounds(Math.abs(diff))} {diff > 0 ? "more" : "less"}</b> than in {sinceLabel(range, from) === "April" ? "April" : `early ${monthName(thisMonth)}`}.</p>
                )}
              </>
            )}
          </section>

          <section className="icard" style={i(2)} aria-label="Kept by Stripe">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span className="ilabel">Kept by Stripe</span>
              <span className="money" style={{ fontSize: 22, fontWeight: 600 }}>{formatPounds(kept.keptPence)}</span>
            </div>
            {kept.poundsPence > 0 && (
              <div className={go ? "keptbar go" : "keptbar"} aria-hidden="true">
                <span style={{ flex: kept.poundsPence }} />
                <span className="kept" style={{ flex: Math.max(kept.keptPence, kept.poundsPence * 0.012) }} />
              </div>
            )}
            <p>
              {kept.per100Pence == null
                ? "Shows once a payout has landed."
                : `About ${kept.per100Pence < 100 ? `${kept.per100Pence}p` : formatPounds(kept.per100Pence)} of every £100 you earn.`}
            </p>
          </section>
        </div>
      </div>
      <TabBar tab="insights" onTab={onTab} grey />
    </main>
  );
}
