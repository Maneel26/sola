import type { HomeData } from "../lib/data.ts";
import { Back } from "../components/Back.tsx";
import { PayoutRow } from "../components/PayoutRow.tsx";
import { groupByMonth } from "../lib/insights.ts";
import { formatPounds } from "../lib/money.ts";

/** Full history, grouped by month with month totals; on its way at the top. */
export function AllPayouts({ data, onBack, onOpen }: { data: HomeData; onBack: () => void; onOpen: (id: string) => void }) {
  const groups = groupByMonth(data.payouts);
  return (
    <main className="screen grey safe-top">
      <div className="page" style={{ paddingTop: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <Back onClick={onBack} />
          <h1 style={{ margin: 0, fontSize: 22 }}>Payouts</h1>
        </div>
        {groups.length === 0 && <p className="empty" style={{ paddingTop: 24 }}>No payouts yet. They appear here once Mercor's emails arrive.</p>}
        {groups.map((g) => (
          <section key={g.key} aria-label={g.title}>
            <div className="sec"><span>{g.title}</span><span className="money" style={{ fontWeight: 600, color: "var(--text)" }}>{g.key === "way" ? "~" : ""}{formatPounds(g.totalPence)}</span></div>
            <div className="list rows">{g.payouts.map((p) => <PayoutRow key={p.id} p={p} onTap={() => onOpen(p.id)} />)}</div>
          </section>
        ))}
      </div>
    </main>
  );
}
