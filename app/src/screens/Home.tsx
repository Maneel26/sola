import { useEffect, useRef, useState } from "react";
import { NotifyCard } from "./NotifyCard.tsx";
import { reduceMotion } from "../lib/motion.ts";
import { useStill } from "../components/Still.ts";
import { PayoutRow } from "../components/PayoutRow.tsx";
import { TabBar, type Tab } from "../components/TabBar.tsx";
import type { HomeData } from "../lib/data.ts";
import {
  changePct, formatPounds, formatUsd, greeting, journeyProgress, landLabel, londonNow, onItsWay, poundsPence,
  recent, shortDate, splitPounds, staleLabel, taxYear, dayName, firstCheck, monthlyCheck, lastTaxYearChip, type Payout, type Deposit,
} from "../lib/money.ts";

const i = (n: number) => ({ "--i": n }) as React.CSSProperties;

/** Counts up from 0 over 900 ms, ease-out (spec: "Home arrive"). */
function useCountUp(target: number) {
  const still = useStill();
  const [value, setValue] = useState(() => (reduceMotion() || still ? target : 0));
  useEffect(() => {
    if (reduceMotion() || still) return setValue(target);
    let frame = 0;
    const start = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 900);
      setValue(Math.round(target * (1 - Math.pow(1 - k, 3))));
      if (k < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, still]);
  return value;
}

function RatePill({ data, now, onTap }: { data: HomeData; now: Date; onTap: () => void }) {
  // Live rate change: the value flashes green for 900 ms (spec).
  const rate = data.live?.usdGbp ?? null;
  const prev = useRef(rate);
  const [flash, setFlash] = useState(false);
  useEffect(() => {
    if (rate != null && prev.current != null && rate !== prev.current) {
      setFlash(true);
      const t = setTimeout(() => setFlash(false), 900);
      prev.current = rate;
      return () => clearTimeout(t);
    }
    prev.current = rate;
  }, [rate]);
  if (!data.live) return null;
  const stale = staleLabel(data.live.fetchedAt, now);
  const pct = data.prevClose ? changePct(data.live.usdGbp, data.prevClose) : null;
  return (
    <button className="ratepill glass money" onClick={onTap} aria-label={`One dollar is ${data.live.usdGbp.toFixed(4)} pounds. Open converter`}>
      <span className={stale ? "dot stale" : "dot"} /><span className={flash ? "val flash" : "val"}>$1 = £{data.live.usdGbp.toFixed(4)}</span>
      {stale ? (
        <span className="quiet">{stale}</span>
      ) : pct != null && Math.abs(pct) >= 0.005 ? (
        <span className={pct > 0 ? "up" : "down"}>{pct > 0 ? "▲" : "▼"}{Math.abs(pct).toFixed(2)}%</span>
      ) : null}
    </button>
  );
}

function OnItsWay({ p, today, onTap }: { p: Payout; today: string; onTap: () => void }) {
  const land = p.expected_land_on ?? p.paid_on;
  const progress = journeyProgress(p.paid_on, land, today);
  const pounds = poundsPence(p);
  return (
    <button className="card" style={{ ...i(0), width: "100%" }} onClick={onTap} aria-label="On its way: open payout">
      <div className="card-head">On its way<span className="pill">{p.rate_final ? "Estimate" : "Early estimate"}</span></div>
      <div className="journey">
        <div className="end"><span className="big money">{formatUsd(p.usd_cents)}</span><span className="tiny">Paid {dayName(p.paid_on)}</span></div>
        <div className="track">
          <div className="line">
            <span className="s" />
            <span className="f" style={{ flex: Math.max(0.5, progress * 9) }} />
            <span className="marker">
              <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 6h7M6.5 3l3 3-3 3" stroke="#fff" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <span className="d" style={{ flex: Math.max(0.5, (1 - progress) * 9) }} />
            <span className="e" />
          </div>
          <span className="where">{progress >= 1 ? "Should be in your bank" : "In transit"}</span>
        </div>
        <div className="end right">
          <span className="big accent money">{pounds == null ? "…" : `~${formatPounds(pounds)}`}</span>
          <span className="tiny">{landLabel(land, today)}</span>
        </div>
      </div>
    </button>
  );
}

export function Home({ data, popPaidOn, onSettings, onConnect, onOpen, onAll, onConvert, onConfirm, onQuickYes, onFixEmail, onTab, onToast }: {
  data: HomeData;
  popPaidOn: string | null; // a deposit just confirmed: its tile pops
  onSettings: () => void;
  onConnect: () => void;
  onOpen: (payoutId: string) => void;
  onAll: () => void;
  onConvert: () => void;
  onConfirm: (d: Deposit, first: boolean) => void;
  onQuickYes: (d: Deposit) => Promise<void>;
  onFixEmail: (email: { id: string; receivedAt: string }) => void;
  onTab: (t: Tab) => void;
  onToast: (text: string) => void;
}) {
  const now = new Date();
  const { date: today, hour } = londonNow(now);
  const year = taxYear(data.payouts, today);
  const shown = useCountUp(year.totalPence);
  const { whole, frac } = splitPounds(shown);
  const way = onItsWay(data.payouts);
  const rows = recent(data.payouts);
  const check = firstCheck(data.payouts);
  const monthly = check ? null : monthlyCheck(data.payouts, data.cutConfirmedAt, today);
  const lastYear = lastTaxYearChip(data.payouts, today);
  const failed = data.failedEmails[0];
  const [quickBusy, setQuickBusy] = useState(false);

  return (
    <main className="screen grey safe-top">
      <div className="hero">
      <div className="top">
        <button className="who" onClick={onSettings} aria-label="Settings">
          <span className="round glass">{data.name.slice(0, 1)}</span>
          <div><small>{greeting(hour)}</small><b>{data.name}</b></div>
        </button>
        <RatePill data={data} now={now} onTap={onConvert} />
      </div>

      <div className="bal">
        <span className="lbl">Earned this tax year</span>
        <div className="amt money" aria-label={formatPounds(year.totalPence)}>
          <span className="c">£</span><span className="w">{whole}</span><span className="p">{frac}</span>
        </div>
        {lastYear != null
          ? <span className="chip year money">Last tax year: {formatPounds(lastYear)}</span>
          : year.keptPence > 0 && <button className="chip money" onClick={() => onTab("insights")}>{formatPounds(year.keptPence)} kept by Stripe ›</button>}
      </div>
      </div>

      <div className="sheet st with-tabs">
        {failed && (
          <div className="card warn" style={i(0)}>
            <div className="card-head">We couldn't read one email</div>
            <span className="lead">From Mercor, received {shortDate(failed.receivedAt.slice(0, 10))}. Tell Sola the dollar amount and it does the rest.</span>
            <button className="btn ink small" onClick={() => onFixEmail(failed)}>Enter the amount</button>
          </div>
        )}
        {monthly && (
          <div className="card check" style={i(0)}>
            <div className="card-head">Quick check</div>
            <span className="lead">
              Did about {formatPounds(monthly.estimatePence ?? 0)} reach your bank{monthly.landOn ? ` on ${dayName(monthly.landOn)}` : ""}? Once a month keeps your rate accurate.
            </span>
            <div style={{ display: "flex", gap: 8 }}>
              <button className="btn ink small" disabled={quickBusy} onClick={async () => { setQuickBusy(true); await onQuickYes(monthly).finally(() => setQuickBusy(false)); }}>
                {quickBusy ? "Saving…" : "Yes, about that"}
              </button>
              <button className="btn small" style={{ background: "var(--white)" }} disabled={quickBusy} onClick={() => onConfirm(monthly, false)}>It was different</button>
            </div>
          </div>
        )}
        {check && (
          <div className="card check" style={i(0)}>
            <div className="card-head">Your first payout landed</div>
            <span className="lead">Check your bank for the Stripe payment{check.landOn ? ` from ${shortDate(check.landOn)}` : ""}. Telling Sola what arrived teaches it your real rate.</span>
            <button className="btn ink small" onClick={() => onConfirm(check, true)}>How much arrived?</button>
          </div>
        )}
        {data.gmail.emailCount === 0 && (
          <div className="card check" style={i(0)}>
            <div className="card-head">Connect your Gmail</div>
            <span className="lead">Sola reads Mercor's payout emails from your Gmail. Set it up once and past payouts come in too.</span>
            <button className="btn ink small" onClick={onConnect}>Set it up</button>
          </div>
        )}
        {way ? (
          <OnItsWay p={way} today={today} onTap={() => onOpen(way.id)} />
        ) : (
          <div className="card" style={i(0)}>
            <div className="card-head">Waiting for Mercor{data.gmail.emailCount > 0 && <span className="pill" style={{ color: "var(--text)" }}><span style={{ width: 6, height: 6, borderRadius: 9, background: "var(--ok)" }} />Connected</span>}</div>
            <span className="waiting">When the next payout email arrives, you'll see it here in pounds, before it reaches your bank.</span>
          </div>
        )}
        {data.gmail.emailCount > 0 && <NotifyCard userId={data.userId} style={{ ...i(1), marginTop: 12 }} onToast={onToast} />}
        <div className="sec" style={i(1)}><h3>Recent</h3>{data.payouts.length > 0 && <button onClick={onAll}>See all</button>}</div>
        {rows.length === 0 && <p className="empty" style={i(2)}>No payouts yet.</p>}
        {rows.map((p, n) => (
          <div key={p.id} style={i(n + 2)}>
            <PayoutRow p={p} highlight={n === 0} pop={p.paid_on === popPaidOn} onTap={() => onOpen(p.id)} />
          </div>
        ))}
      </div>
      <TabBar tab="home" onTab={onTab} />
    </main>
  );
}
