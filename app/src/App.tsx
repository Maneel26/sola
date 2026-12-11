import { useEffect, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { confirmDeposit, isDemo, loadHome, loadLiveRate, supabase, type HomeData } from "./lib/data.ts";
import { depositFor, recent, type Deposit } from "./lib/money.ts";
import { haptic, ms } from "./lib/motion.ts";
import { Home } from "./screens/Home.tsx";
import { SignIn } from "./screens/SignIn.tsx";
import { Welcome } from "./screens/Welcome.tsx";
import { Connect } from "./screens/Connect.tsx";
import { Insights } from "./screens/Insights.tsx";
import { AllPayouts } from "./screens/AllPayouts.tsx";
import { PayoutDetail } from "./screens/PayoutDetail.tsx";
import { ConfirmSheet } from "./screens/ConfirmSheet.tsx";
import { ConvertSheet } from "./screens/ConvertSheet.tsx";
import { Settings } from "./screens/Settings.tsx";
import { CouldntReadSheet, DeleteSheet } from "./screens/EdgeSheets.tsx";
import type { Tab } from "./components/TabBar.tsx";
import { Still } from "./components/Still.ts";

/** A screen once signed in. The navigation stack is a list of these; the last is on top. */
type View =
  | { name: "home" }
  | { name: "insights" }
  | { name: "connect" }
  | { name: "all" }
  | { name: "settings" }
  | { name: "detail"; id: string };

const keyOf = (v: View) => (v.name === "detail" ? `detail-${v.id}` : v.name);

type Sheet =
  | { kind: "confirm"; deposit: Deposit; first: boolean }
  | { kind: "convert" }
  | { kind: "fix"; email: { id: string; receivedAt: string } }
  | { kind: "delete" }
  | null;

type State =
  | { kind: "loading" }
  | { kind: "signed_out"; message?: string; step: "welcome" | "signin" }
  | { kind: "not_linked"; email: string }
  | { kind: "ready"; data: HomeData }
  | { kind: "error"; message: string };

const PUSH_MS = 460;
const FADE_MS = 250;
const SHEET_OUT_MS = 240;

export function App() {
  const [state, setState] = useState<State>({ kind: "loading" });
  // Navigation (spec Motion: push 460 ms with the screen below sliding to -28%; tabs crossfade 250 ms).
  const [stack, setStack] = useState<View[]>([{ name: "home" }]);
  const [enter, setEnter] = useState<"push-in" | "fade-in" | null>(null);
  const [exiting, setExiting] = useState<{ view: View; kind: "exit-pop" | "exit-fade" } | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const [sheet, setSheet] = useState<Sheet>(null);
  const [sheetClosing, setSheetClosing] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [popPaidOn, setPopPaidOn] = useState<string | null>(null);

  // Every screen starts light grey at the top (iOS samples the status bar colour from it
  // once). The page colour behind the app matches the screen's bottom, for overscroll.
  const topName = state.kind === "ready" ? stack[stack.length - 1].name : null;
  useEffect(() => {
    const whiteBottom = topName === "home" || topName === "detail";
    document.documentElement.style.setProperty("--page-bg", whiteBottom ? "#ffffff" : "#f6f4f6");
  }, [topName]);

  async function load(session: Session | null, first = false) {
    if (!session && !isDemo()) return setState({ kind: "signed_out", step: "welcome" });
    try {
      const data = await loadHome();
      if (!data) return setState({ kind: "not_linked", email: session?.user.email ?? "" });
      setState({ kind: "ready", data });
      // Not connected yet (no email ever arrived): set up Gmail first.
      if (first && data.gmail.emailCount === 0) setStack([{ name: "home" }, { name: "connect" }]);
    } catch (e) {
      setState({ kind: "error", message: e instanceof Error ? e.message : String(e) });
    }
  }
  const reload = () => supabase.auth.getSession().then(({ data }) => load(data.session));

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => load(data.session, true));
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "SIGNED_OUT") load(session, true);
    });
    // Coming back to the app (it stays open in the background on iPhone): refresh.
    const onVisible = () => document.visibilityState === "visible" && supabase.auth.getSession().then(({ data }) => data.session && load(data.session));
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      sub.subscription.unsubscribe();
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  // Live rate: while the app is open and on screen, check every minute for a newer one
  // (the server saves one every 15 minutes). The pill flashes when it changes.
  const ready = state.kind === "ready";
  useEffect(() => {
    if (!ready) return;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const live = await loadLiveRate();
        if (!live) return;
        setState((s) => (s.kind === "ready" && s.data.live?.fetchedAt !== live.fetchedAt ? { ...s, data: { ...s.data, live } } : s));
      } catch {
        // offline: the pill shows the rate's age and turns grey after an hour
      }
    };
    const id = window.setInterval(tick, 60_000);
    return () => window.clearInterval(id);
  }, [ready]);

  function settle(after: number) {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setEnter(null);
      setExiting(null);
    }, after);
  }

  function push(v: View) {
    setExiting(null);
    setStack((s) => [...s, v]);
    setEnter(ms(PUSH_MS) ? "push-in" : null);
    settle(ms(PUSH_MS));
  }

  function back() {
    if (stack.length < 2) return;
    setEnter(null);
    if (ms(PUSH_MS)) setExiting({ view: stack[stack.length - 1], kind: "exit-pop" });
    setStack(stack.slice(0, -1));
    settle(ms(PUSH_MS));
  }

  function tab(t: Tab) {
    const top = stack[stack.length - 1];
    if (stack.length === 1 && top.name === t) return;
    if (ms(FADE_MS)) setExiting({ view: top, kind: "exit-fade" });
    setStack([t === "home" ? { name: "home" } : { name: "insights" }]);
    setEnter(ms(FADE_MS) ? "fade-in" : null);
    settle(ms(FADE_MS));
  }

  function showToast(text: string) {
    setToast(text);
    setTimeout(() => setToast(null), 2800);
  }

  function closeSheet() {
    setSheetClosing(true);
    setTimeout(() => {
      setSheet(null);
      setSheetClosing(false);
    }, ms(SHEET_OUT_MS));
  }

  /** After a confirmation: close, refresh, and pop that payout's tile on Home. */
  async function confirmed(paidOn: string, cut: number | null, prefix: string) {
    closeSheet();
    await reload();
    setPopPaidOn(paidOn);
    setTimeout(() => setPopPaidOn(null), 900);
    showToast(cut == null ? prefix : `${prefix} · Stripe's cut is ${(cut * 100).toFixed(2)}%`);
  }

  async function quickYes(d: Deposit) {
    haptic();
    try {
      const { cut } = await confirmDeposit(d.paidOn, d.estimatePence ?? 0);
      await confirmed(d.paidOn, cut, "Thanks, saved");
    } catch (e) {
      showToast(e instanceof Error ? e.message : String(e));
    }
  }

  const signOut = () => {
    setStack([{ name: "home" }]);
    supabase.auth.signOut();
  };

  // Screens outside the signed-in stack still sit in the full-screen frame.
  const framed = (node: React.ReactNode) => <div className="stage"><div className="layer is-top">{node}</div></div>;

  switch (state.kind) {
    case "loading":
      return framed(<main className="screen grey" aria-busy="true" />);
    case "signed_out":
      return framed(state.step === "welcome"
        ? <Welcome onStart={() => setState({ kind: "signed_out", step: "signin" })} />
        : <SignIn message={state.message} onBack={() => setState({ kind: "signed_out", step: "welcome" })} />);
    case "not_linked":
      return framed(
        <main className="screen grad safe-top">
          <div className="center">
            <p>{state.email || "This account"} isn't linked to Sola. Sign in with the Gmail that gets your Mercor emails.</p>
            <button className="btn white" style={{ maxWidth: 320 }} onClick={signOut}>Use another account</button>
          </div>
        </main>,
      );
    case "error":
      return framed(
        <main className="screen grad safe-top">
          <div className="center">
            <p>Sola couldn't load your payouts. {state.message}</p>
            <button className="btn white" style={{ maxWidth: 320 }} onClick={reload}>Try again</button>
          </div>
        </main>,
      );
  }

  const data = state.data;
  const open = (id: string) => push({ name: "detail", id });

  function render(v: View): React.ReactNode {
    switch (v.name) {
      case "connect":
        return (
          <Connect
            data={data}
            onDone={() => (stack.length > 1 ? back() : setStack([{ name: "home" }]))}
            onBack={data.gmail.emailCount > 0 || stack.length > 1 ? back : undefined}
          />
        );
      case "insights":
        return <Insights data={data} onTab={tab} />;
      case "all":
        return <AllPayouts data={data} onBack={back} onOpen={open} />;
      case "detail":
        return <PayoutDetail data={data} id={v.id} onBack={back} onCorrect={(deposit) => setSheet({ kind: "confirm", deposit, first: false })} />;
      case "settings": {
        const latest = recent(data.payouts, 1)[0];
        return (
          <Settings
            data={data}
            onBack={back}
            onConnect={() => push({ name: "connect" })}
            onRecheck={latest ? () => setSheet({ kind: "confirm", deposit: depositFor(data.payouts, latest.paid_on), first: false }) : null}
            onSignOut={signOut}
            onDelete={() => setSheet({ kind: "delete" })}
            onToast={showToast}
            onChanged={reload}
          />
        );
      }
      default:
        return (
          <Home
            data={data}
            popPaidOn={popPaidOn}
            onSettings={() => push({ name: "settings" })}
            onConnect={() => push({ name: "connect" })}
            onOpen={open}
            onAll={() => push({ name: "all" })}
            onConvert={() => setSheet({ kind: "convert" })}
            onConfirm={(deposit, first) => setSheet({ kind: "confirm", deposit, first })}
            onQuickYes={quickYes}
            onFixEmail={(email) => setSheet({ kind: "fix", email })}
            onTab={tab}
            onToast={showToast}
          />
        );
    }
  }

  const top = stack.length - 1;
  return (
    <>
      <div className="stage">
      {stack.map((v, n) => (
        <div
          key={keyOf(v)}
          className={["layer", n === top ? "is-top" : "is-past", n === top && enter ? enter : "", n === top && sheet && !sheetClosing ? "behind" : ""].filter(Boolean).join(" ")}
          aria-hidden={n !== top}
          inert={n !== top}
        >
          {render(v)}
        </div>
      ))}
      {exiting && (
        <div key={`exit-${keyOf(exiting.view)}`} className={`layer ${exiting.kind}`} aria-hidden inert>
          <Still.Provider value={true}>{render(exiting.view)}</Still.Provider>
        </div>
      )}
      </div>
      {sheet?.kind === "confirm" && (
        <ConfirmSheet
          deposit={sheet.deposit}
          first={sheet.first}
          closing={sheetClosing}
          onClose={closeSheet}
          onSaved={(cut) => confirmed(sheet.deposit.paidOn, cut, "Saved")}
        />
      )}
      {sheet?.kind === "convert" && <ConvertSheet data={data} closing={sheetClosing} onClose={closeSheet} />}
      {sheet?.kind === "fix" && (
        <CouldntReadSheet data={data} email={sheet.email} closing={sheetClosing} onClose={closeSheet} onDone={async (m) => { closeSheet(); await reload(); showToast(m); }} />
      )}
      {sheet?.kind === "delete" && <DeleteSheet data={data} closing={sheetClosing} onClose={closeSheet} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </>
  );
}
