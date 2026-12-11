import { useEffect, useState } from "react";
import { pushState, turnOnPush, type PushState } from "../lib/push.ts";
import { haptic } from "../lib/motion.ts";

const LATER_KEY = "sola.notifyLater";
const WEEK = 7 * 864e5;

function laterActive(): boolean {
  try {
    return Date.now() - Number(localStorage.getItem(LATER_KEY) ?? 0) < WEEK;
  } catch {
    return false;
  }
}

/** Home card that turns notifications on (step 6). Hidden once they're on. */
export function NotifyCard({ userId, style, onToast }: { userId: string; style?: React.CSSProperties; onToast: (t: string) => void }) {
  const forced = import.meta.env.DEV ? (new URLSearchParams(location.search).get("push") as PushState | null) : null;
  const [state, setState] = useState<PushState | null>(forced);
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(laterActive);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!forced) pushState().then(setState).catch(() => setState("unsupported"));
  }, [forced]);

  if (!state || state === "on" || state === "unsupported" || (hidden && state === "off")) return null;

  async function turnOn() {
    haptic();
    setBusy(true);
    setError(null);
    try {
      await turnOnPush(userId);
      setState("on");
      onToast("Notifications are on");
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      if (message === "denied") setState("denied");
      else setError(message);
    }
    setBusy(false);
  }

  function later() {
    try {
      localStorage.setItem(LATER_KEY, String(Date.now()));
    } catch {
      // private mode: just hide for now
    }
    setHidden(true);
  }

  return (
    <div className="card check" style={style}>
      <div className="card-head">{state === "denied" ? "Notifications are off" : "Get told when Mercor pays"}</div>
      <span className="lead">
        {state === "needs_home_screen" && "Open Sola from the icon on your Home Screen to turn on notifications."}
        {state === "off" && "A notification when a payout is on its way, and another on the day it should be in your bank."}
        {state === "denied" && "You said no earlier. To change it: iPhone Settings → Notifications → Sola → Allow Notifications."}
      </span>
      {error && <span className="lead" style={{ color: "var(--bad)" }} role="alert">{error}</span>}
      {state === "off" && (
        <div style={{ display: "flex", gap: 8 }}>
          <button className="btn ink small" onClick={turnOn} disabled={busy}>{busy ? "Turning on…" : "Turn on"}</button>
          <button className="btn small" style={{ background: "var(--white)" }} onClick={later} disabled={busy}>Not now</button>
        </div>
      )}
    </div>
  );
}
