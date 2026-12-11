import { useEffect, useRef, useState } from "react";
import { confirmDeposit } from "../lib/data.ts";
import { haptic } from "../lib/motion.ts";
import { formatPounds, formatUsd, keptLabel, parsePounds, shortDate, type Deposit } from "../lib/money.ts";

/**
 * "How much reached your bank?" (spec: First payout check, Correct amount). Saving
 * teaches Sola Stripe's real cut. One deposit covers all of a day's payouts.
 */
export function ConfirmSheet({ deposit, first, closing, onClose, onSaved }: {
  deposit: Deposit;
  first: boolean;
  closing: boolean;
  onClose: () => void;
  onSaved: (cut: number | null) => void;
}) {
  const start = deposit.actualPence ?? deposit.estimatePence;
  const [text, setText] = useState(start == null ? "" : (start / 100).toFixed(2));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const pence = parsePounds(text);
  const kept = pence == null ? null : keptLabel(deposit, pence);
  const corrected = deposit.actualPence != null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  async function save() {
    if (pence == null) return setError("Enter the amount that reached your bank, like 138.15.");
    haptic();
    setBusy(true);
    setError(null);
    try {
      const { cut } = await confirmDeposit(deposit.paidOn, pence);
      onSaved(cut);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  const many = deposit.payouts.length > 1;
  return (
    <>
      <div className={closing ? "scrim closing" : "scrim"} onClick={() => !busy && onClose()} />
      <div className={closing ? "modal closing" : "modal"} role="dialog" aria-modal="true" aria-labelledby="confirm-q">
        <span className="handle" />
        {first && (
          <span className="tick" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 24 24"><path d="M6 12.5l4 4 8-9" stroke="#008A33" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
          </span>
        )}
        <span className="sub">
          {first ? "Your first payout landed" : corrected ? "Change what landed" : `Landed ${deposit.landOn ? shortDate(deposit.landOn) : ""}`}
        </span>
        <span className="q" id="confirm-q">How much reached<br />your bank?</span>
        <label className="amount" onClick={() => input.current?.focus()}>
          <span>£</span>
          <input
            ref={input}
            inputMode="decimal"
            aria-label="Amount that reached your bank, in pounds"
            value={text}
            onChange={(e) => { setText(e.target.value); setError(null); }}
            onFocus={(e) => e.target.select()}
            disabled={busy}
          />
        </label>
        <span className="keptchip money">
          from {formatUsd(deposit.usdCents)}{many ? ` (${deposit.payouts.length} payouts)` : ""}
          {kept && <> · Stripe kept <b>{kept}</b></>}
        </span>
        {deposit.estimatePence != null && !corrected && (
          <span className="note money">Sola estimated about {formatPounds(deposit.estimatePence)}</span>
        )}
        {error && <span className="err" role="alert">{error}</span>}
        <button className="btn ink" style={{ marginTop: 16 }} onClick={save} disabled={busy}>
          {busy ? "Saving…" : "That's right"}
        </button>
        <span className="note" style={{ paddingTop: 6 }}>
          {many ? "Stripe paid these together, so enter the one amount you got. " : ""}It teaches Sola your real rate.
        </span>
      </div>
    </>
  );
}
