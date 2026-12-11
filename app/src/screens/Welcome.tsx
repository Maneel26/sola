const i = (n: number) => ({ "--i": n }) as React.CSSProperties;

/** First screen when signed out (prototype "Welcome"). */
export function Welcome({ onStart }: { onStart: () => void }) {
  return (
    <main className="screen grad safe-top signin welcome">
      <div className="welcome-cards st" aria-hidden="true">
        <div className="wcard usd" style={i(0)}>
          <span className="round" style={{ background: "#1F7A4D" }}>$</span>
          <span className="grow"><span style={{ color: "rgba(255,255,255,.7)" }}>Mercor paid</span><span className="money">$326.00</span></span>
        </div>
        <svg width="24" height="34" viewBox="0 0 24 34" style={i(1)}>
          <path d="M12 2v26M5 21l7 7 7-7" stroke="rgba(255,255,255,.7)" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="3 4" />
        </svg>
        <div className="wcard gbp" style={i(2)}>
          <span className="round" style={{ background: "var(--accent)" }}>£</span>
          <span className="grow"><span className="t13">Lands Friday</span><span className="money">£241.50</span></span>
          <span className="pill" style={{ background: "var(--accent-tint)" }}>−£2.24 kept</span>
        </div>
      </div>
      <div className="intro st">
        <h1 style={i(3)}>Your dollar pay,<br />in pounds.</h1>
        <p style={i(4)}>Know what lands before it lands, and what conversion costs you.</p>
      </div>
      <div className="foot">
        <button className="btn white" onClick={onStart}>Get started</button>
        <p className="small">Set up once. Takes a few minutes.</p>
      </div>
    </main>
  );
}
