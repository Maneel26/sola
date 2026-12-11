export type Tab = "home" | "insights";

/** Floating pill with the two tabs (spec: Earnings, Insights). */
export function TabBar({ tab, onTab, grey }: { tab: Tab; onTab: (t: Tab) => void; grey?: boolean }) {
  return (
    <nav className={grey ? "tabbar g" : "tabbar"} aria-label="Sections">
      <div className="tabs">
        <button className={tab === "home" ? "on" : ""} aria-current={tab === "home" ? "page" : undefined} onClick={() => onTab("home")}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v10M7.5 9.5L12 14l4.5-4.5" stroke="currentColor" strokeWidth="2.4" fill="none" strokeLinecap="round" strokeLinejoin="round" /><path d="M5 19.5h14" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" /></svg>
          Earnings
        </button>
        <button className={tab === "insights" ? "on" : ""} aria-current={tab === "insights" ? "page" : undefined} onClick={() => onTab("insights")}>
          <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><rect x="4" y="12" width="3.5" height="8" rx="1.5" fill="currentColor" /><rect x="10.25" y="7" width="3.5" height="13" rx="1.5" fill="currentColor" /><rect x="16.5" y="3.5" width="3.5" height="16.5" rx="1.5" fill="currentColor" /></svg>
          Insights
        </button>
      </div>
    </nav>
  );
}
