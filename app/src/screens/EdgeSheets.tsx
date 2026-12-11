import { useEffect, useState } from "react";
import { deleteMyData, resolveEmail, type HomeData } from "../lib/data.ts";
import { formatPounds, shortDate } from "../lib/money.ts";
import { haptic } from "../lib/motion.ts";

function useEscape(onClose: () => void, busy: boolean) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [busy, onClose]);
}

const Warn = () => (
  <span className="round" style={{ width: 52, height: 52, background: "var(--warn-soft)" }}>
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v6" stroke="#B26B00" strokeWidth="2.4" strokeLinecap="round" /><circle cx="12" cy="17" r="1.4" fill="#B26B00" /></svg>
  </span>
);

/** "We couldn't read one email" (spec edge case): type the dollar amount, or say it isn't a payout. */
export function CouldntReadSheet({ data, email, closing, onClose, onDone }: {
  data: HomeData;
  email: { id: string; receivedAt: string };
  closing: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEscape(onClose, busy);
  const usd = Number(text.replace(/[$,\s]/g, ""));
  const valid = text.trim() !== "" && Number.isFinite(usd) && usd >= 1;
  const rate = data.live?.usdGbp ?? data.prevClose;
  const about = valid && rate ? Math.round(usd * 100 * rate * (1 - data.cut)) : null;

  async function act(save: boolean) {
    if (save && !valid) return setError("Enter the dollar amount from the email, like 410.");
    if (save) haptic();
    setBusy(true);
    setError(null);
    try {
      await resolveEmail(email.id, save ? Math.round(usd * 100) : null);
      onDone(save ? "Payout saved" : "Got it, not a payout");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <>
      <div className={closing ? "scrim closing" : "scrim"} onClick={() => !busy && onClose()} />
      <div className={closing ? "modal left closing" : "modal left"} role="dialog" aria-modal="true" aria-labelledby="cr-title">
        <span className="handle" />
        <Warn />
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          <b id="cr-title" style={{ fontSize: 22 }}>We couldn't read one email</b>
          <span className="sub" style={{ textAlign: "left" }}>From Mercor, received {shortDate(email.receivedAt.slice(0, 10))}. Tell us the dollar amount and Sola does the rest.</span>
        </div>
        <label className="field" style={{ border: "1.5px solid var(--accent)" }}>
          <span>Dollar amount</span>
          <span className="usd-in" style={{ fontSize: 32 }}><span>$</span><input inputMode="decimal" value={text} onChange={(e) => { setText(e.target.value); setError(null); }} aria-label="Dollar amount" disabled={busy} /></span>
        </label>
        {about != null && (
          <div style={{ display: "flex", justifyContent: "space-between", padding: "0 4px", fontSize: 14 }}>
            <span style={{ color: "var(--text2)" }}>Lands as about</span><b className="money" style={{ color: "var(--accent)" }}>{formatPounds(about)}</b>
          </div>
        )}
        {error && <span className="err" role="alert">{error}</span>}
        <button className="btn ink" onClick={() => act(true)} disabled={busy}>{busy ? "Saving…" : "Save payout"}</button>
        <button className="link" style={{ color: "var(--text2)" }} onClick={() => act(false)} disabled={busy}>It's not a payout</button>
      </div>
    </>
  );
}

/** Delete my data (spec): everything, after an explicit second tap. */
export function DeleteSheet({ data, closing, onClose }: { data: HomeData; closing: boolean; onClose: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEscape(onClose, busy);

  async function go() {
    haptic();
    setBusy(true);
    setError(null);
    try {
      await deleteMyData(); // signs out; the app returns to Welcome
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  }

  return (
    <>
      <div className={closing ? "scrim closing" : "scrim"} onClick={() => !busy && onClose()} />
      <div className={closing ? "modal left closing" : "modal left"} role="alertdialog" aria-modal="true" aria-labelledby="del-title">
        <span className="handle" />
        <b id="del-title" style={{ fontSize: 22 }}>Delete everything?</b>
        <span className="sub" style={{ textAlign: "left", lineHeight: 1.45 }}>
          This permanently deletes your {data.payouts.length} payout{data.payouts.length === 1 ? "" : "s"}, the Mercor emails Sola stored, your notification settings and your sign-in. It can't be undone.
        </span>
        <span className="sub" style={{ textAlign: "left", lineHeight: 1.45 }}>
          Your Gmail script will stop being accepted. To stop it running, delete its trigger at script.google.com.
        </span>
        {error && <span className="err" role="alert">{error}</span>}
        <button className="btn danger" onClick={go} disabled={busy}>{busy ? "Deleting…" : "Delete everything"}</button>
        <button className="link" style={{ color: "var(--text2)" }} onClick={onClose} disabled={busy}>Cancel</button>
      </div>
    </>
  );
}
