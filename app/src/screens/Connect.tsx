import { useState } from "react";
import type { HomeData } from "../lib/data.ts";
import { manifestText, scriptFor } from "../lib/script.ts";
import { shortDate } from "../lib/money.ts";

function CopyButton({ label, text }: { label: string; text: () => string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text());
      setState("done");
    } catch {
      setState("failed");
    }
    setTimeout(() => setState("idle"), 2200);
  }
  return (
    <button className={state === "done" ? "copy done" : "copy"} onClick={copy}>
      {state === "done" ? "Copied" : state === "failed" ? "Couldn't copy" : label}
    </button>
  );
}

const Back = ({ onClick }: { onClick: () => void }) => (
  <button className="round grey back" onClick={onClick} aria-label="Back">
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M10 3L5 8l5 5" stroke="#232023" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
  </button>
);

/**
 * Connect Gmail (spec "Connect emails", reworked for the free Gmail script): the
 * script is copied with this user's key already in it, so there's nothing to fill in.
 */
export function Connect({ data, onDone, onBack }: { data: HomeData; onDone: () => void; onBack?: () => void }) {
  const { address, key, lastEmailAt, emailCount } = data.gmail;
  const connected = emailCount > 0;
  const scriptHome = `https://script.google.com/home?authuser=${encodeURIComponent(address)}`;

  return (
    <main className="screen grey safe-top">
      <div className="page">
        {onBack && <Back onClick={onBack} />}
        <span className="round" style={{ width: 52, height: 52, borderRadius: 16, background: "var(--accent-tint)", marginTop: 16 }}>
          <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5.5" width="18" height="13" rx="3" stroke="#5B47FB" strokeWidth="2" fill="none" /><path d="M4 7.5l8 5.5 8-5.5" stroke="#5B47FB" strokeWidth="2" fill="none" strokeLinejoin="round" /></svg>
        </span>
        <h1>Connect your Gmail</h1>
        <p className="lead">A small script in your own Google account reads only Mercor's payout emails, every 5 minutes, and sends them to Sola. It can't change or send anything.</p>

        <div className="status" role="status">
          <span className={connected ? "light" : "light off"} />
          <span className="grow">
            <span style={{ fontSize: 15, fontWeight: 600 }}>{connected ? "Connected" : "Not connected yet"}</span>
            <span className="t13">
              {connected && lastEmailAt
                ? `${address} · last Mercor email ${shortDate(lastEmailAt.slice(0, 10))}`
                : `Set it up in ${address}`}
            </span>
          </span>
        </div>

        <ol className="steps">
          <li><span className="num">1</span><span className="body">
            <span>On a computer, open <a href={scriptHome} target="_blank" rel="noreferrer">script.google.com</a> signed in as <b>{address}</b>, and click <b>New project</b>.</span>
          </span></li>
          <li><span className="num">2</span><span className="body">
            <span>Replace everything in <b>Code.gs</b> with the script. Your key is already in it.</span>
            <CopyButton label="Copy script" text={() => scriptFor(key)} />
          </span></li>
          <li><span className="num">3</span><span className="body">
            <span>In <b>Project Settings</b>, tick <b>Show "appsscript.json"</b>, then replace that file with this one.</span>
            <CopyButton label="Copy settings file" text={() => manifestText} />
          </span></li>
          <li><span className="num">4</span><span className="body">
            <span>Back in Code.gs, choose <b>setup</b>, press <b>Run</b>, and allow access. Google says the app isn't verified because it's yours: choose <b>Advanced → Go to Sola</b>.</span>
          </span></li>
        </ol>

        <div className="foot">
          <button className="btn ink" onClick={onDone}>{connected ? "Done" : "I've done it"}</button>
          {connected && <p className="t13" style={{ textAlign: "center" }}>Already connected: you only need these steps to set it up again.</p>}
        </div>
      </div>
    </main>
  );
}
