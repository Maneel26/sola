import { useEffect, useRef, useState } from "react";
import type { HomeData } from "../lib/data.ts";
import { reduceMotion } from "../lib/motion.ts";
import { formatPounds, staleLabel } from "../lib/money.ts";

const QUICK = [100, 500, 1000];

/** Pounds shown rolling to a new value over 380 ms (spec: converter). */
function useRoll(target: number) {
  const [shown, setShown] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    if (reduceMotion()) return setShown(target);
    const start = performance.now();
    const a = from.current;
    let frame = 0;
    const tick = (t: number) => {
      const k = Math.min(1, (t - start) / 380);
      setShown(Math.round(a + (target - a) * (1 - Math.pow(1 - k, 3))));
      if (k < 1) frame = requestAnimationFrame(tick);
      else from.current = target;
    };
    frame = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(frame); from.current = target; };
  }, [target]);
  return shown;
}

/** What-if converter (spec: Convert), opened from the rate pill. */
export function ConvertSheet({ data, closing, onClose }: { data: HomeData; closing: boolean; onClose: () => void }) {
  const [text, setText] = useState("500");
  const rate = data.live?.usdGbp ?? data.prevClose;
  const stale = data.live ? staleLabel(data.live.fetchedAt, new Date()) : "offline";
  const usd = Number(text.replace(/[$,\s]/g, ""));
  const valid = Number.isFinite(usd) && usd >= 0 && text.trim() !== "";
  const pence = rate && valid ? Math.round(usd * 100 * rate * (1 - data.cut)) : 0;
  const shown = useRoll(pence);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <>
      <div className={closing ? "scrim closing" : "scrim"} onClick={onClose} />
      <div className={closing ? "modal left closing" : "modal left"} role="dialog" aria-modal="true" aria-labelledby="convert-title">
        <span className="handle" />
        <div className="modal-head">
          <b id="convert-title" style={{ fontSize: 22 }}>Convert</b>
          {rate && (
            <span className="live money">
              <span className={stale ? "ldot stale" : "ldot"} />$1 = £{rate.toFixed(4)} · {stale ?? "live"}
            </span>
          )}
        </div>
        <div className="fields">
          <label className="field">
            <span>If you're paid</span>
            <span className="usd-in"><span>$</span><input inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onFocus={(e) => e.target.select()} aria-label="Dollars" /></span>
          </label>
          <div className="field tint" aria-live="polite">
            <span>You'd get</span>
            <span className="out money">{rate ? formatPounds(shown) : "Rate not available"}</span>
          </div>
        </div>
        <div className="qa">
          {QUICK.map((v) => (
            <button key={v} className={usd === v ? "on" : ""} onClick={() => setText(String(v))}>${v.toLocaleString("en-US")}</button>
          ))}
        </div>
        <p className="note" style={{ margin: 0, textAlign: "left" }}>
          Includes Stripe's {(data.cut * 100).toFixed(2)}% cut, learned from your payouts.{stale && stale !== "offline" ? " Live rate paused; using the last one." : ""}
        </p>
      </div>
    </>
  );
}
