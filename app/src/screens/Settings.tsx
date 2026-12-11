import { useEffect, useState } from "react";
import { setNotify, type HomeData } from "../lib/data.ts";
import { londonNow, shortDate, toCsv } from "../lib/money.ts";
import { pushState, turnOnPush, type PushState } from "../lib/push.ts";
import { Back } from "../components/Back.tsx";

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (v: boolean) => void }) {
  return (
    <div className="li">
      <span className="n">{label}</span>
      <button className="toggle" role="switch" aria-checked={on} aria-label={label} onClick={() => onChange(!on)}><i /></button>
    </div>
  );
}

/** Export: the share sheet with a CSV file where the phone supports it, else a download. */
async function exportCsv(data: HomeData) {
  const name = `sola-payouts-${londonNow(new Date()).date}.csv`;
  const file = new File([toCsv(data.payouts)], name, { type: "text/csv" });
  if (navigator.canShare?.({ files: [file] })) {
    await navigator.share({ files: [file], title: "Sola payouts" }).catch(() => {});
    return;
  }
  const url = URL.createObjectURL(file);
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Settings (spec): account, Mercor, Stripe's cut, notifications, your data. */
export function Settings({ data, onBack, onConnect, onRecheck, onSignOut, onDelete, onToast, onChanged }: {
  data: HomeData;
  onBack: () => void;
  onConnect: () => void;
  onRecheck: (() => void) | null; // null when nothing has landed to recheck against
  onSignOut: () => void;
  onDelete: () => void;
  onToast: (t: string) => void;
  onChanged: () => void;
}) {
  const [way, setWay] = useState(data.notifyOnWay);
  const [landed, setLanded] = useState(data.notifyLanded);
  const [device, setDevice] = useState<PushState | null>(null);

  useEffect(() => {
    pushState().then(setDevice).catch(() => setDevice("unsupported"));
  }, []);

  async function flip(key: "notify_on_way" | "notify_landed", value: boolean) {
    const set = key === "notify_on_way" ? setWay : setLanded;
    set(value);
    try {
      await setNotify(data.userId, { [key]: value });
      onChanged();
    } catch (e) {
      set(!value);
      onToast(`Couldn't save: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  async function deviceOn() {
    try {
      await turnOnPush(data.userId);
      setDevice("on");
      onToast("Notifications are on");
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      if (m === "denied") setDevice("denied");
      else onToast(m);
    }
  }

  const deviceText: Record<PushState, string> = {
    on: "On for this iPhone",
    off: "Off for this iPhone",
    denied: "Blocked in iPhone Settings → Notifications → Sola",
    needs_home_screen: "Open Sola from your Home Screen to turn them on",
    unsupported: "Not available in this browser",
  };
  const { lastEmailAt, address } = data.gmail;

  return (
    <main className="screen grey safe-top">
      <div className="settings">
        <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "8px 4px 0" }}>
          <Back onClick={onBack} />
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 600 }}>Settings</h1>
        </div>

        <div className="profile">
          <span className="round" style={{ width: 48, height: 48, background: "var(--grad)", color: "#fff", fontSize: 19, fontWeight: 600 }}>{data.name.slice(0, 1)}</span>
          <div className="grow"><b style={{ fontSize: 17 }}>{data.name}</b><span className="t13">Signed in with Google{data.signedInAs ? ` · ${data.signedInAs}` : ""}</span></div>
        </div>

        <div className="glabel">Payouts</div>
        <div className="list">
          <button className="li" onClick={onConnect}>
            <div className="grow"><span className="n">Mercor</span><span className="t13">{lastEmailAt ? `Last email ${shortDate(lastEmailAt.slice(0, 10))}` : "No emails yet"} · {address}</span></div>
            <span className="status-tag"><span className={lastEmailAt ? "ldot" : "ldot stale"} />{lastEmailAt ? "Connected" : "Set up"}</span>
          </button>
          <div className="li">
            <div className="grow"><span className="n">Stripe's cut</span><span className="t13">{(data.cut * 100).toFixed(2)}%, learned from your payouts</span></div>
            {onRecheck && <button className="linkbtn" style={{ fontSize: 14 }} onClick={onRecheck}>Recheck</button>}
          </div>
        </div>

        <div className="glabel">Notifications</div>
        <div className="list">
          <Toggle label="Payout on its way" on={way} onChange={(v) => flip("notify_on_way", v)} />
          <Toggle label="Should be in your bank" on={landed} onChange={(v) => flip("notify_landed", v)} />
          {device && (
            <div className="li">
              <span className="t13" style={{ flex: 1 }}>{deviceText[device]}</span>
              {device === "off" && <button className="linkbtn" style={{ fontSize: 14 }} onClick={deviceOn}>Turn on</button>}
            </div>
          )}
        </div>

        <div className="glabel">Your data</div>
        <div className="list">
          <button className="li" onClick={() => exportCsv(data)}><span className="n">Export payouts (CSV)</span><span style={{ color: "var(--text3)" }}>›</span></button>
          <button className="li" onClick={onSignOut}><span className="n">Sign out</span></button>
          <button className="li" onClick={onDelete}><span className="n" style={{ color: "var(--bad)" }}>Delete my data</span></button>
        </div>
      </div>
    </main>
  );
}
