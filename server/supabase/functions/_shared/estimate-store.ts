// Supabase implementation of EstimateStore (Deno only: uses the npm: specifier).
// Postgres numeric columns come back as strings, so they're converted here.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import type { EstimateStore, PayoutState } from "../../../estimate/refresh.ts";

const num = (v: unknown) => (v == null ? null : Number(v));

export function supabaseEstimateStore(db: SupabaseClient): EstimateStore {
  const check = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };
  return {
    async users() {
      const { data, error } = await db.from("users").select("id, stripe_cut, land_delay_days");
      check("users", error);
      return (data ?? []).map((u) => ({ id: u.id, stripe_cut: Number(u.stripe_cut), land_delay_days: u.land_delay_days }));
    },
    async payouts(userId) {
      const { data, error } = await db
        .from("payouts")
        .select("id, user_id, usd_cents, paid_on, promised_max_days, market_rate, market_rate_date, rate_final, estimated_gbp_pence, actual_gbp_pence, expected_land_on, status")
        .eq("user_id", userId);
      check("payouts", error);
      return (data ?? []).map((p) => ({ ...p, market_rate: num(p.market_rate) }) as PayoutState);
    },
    async rates(fromDate) {
      const { data, error } = await db.from("rates").select("date, usd_gbp").gte("date", fromDate).order("date");
      check("rates", error);
      return (data ?? []).map((r) => ({ date: r.date, usdGbp: Number(r.usd_gbp) }));
    },
    async saveRates(rates) {
      if (rates.length === 0) return;
      const { error } = await db.from("rates").upsert(
        rates.map((r) => ({ date: r.date, usd_gbp: r.usdGbp, source: "ecb", fetched_at: new Date().toISOString() })),
        { onConflict: "date" },
      );
      check("rates upsert", error);
    },
    async updatePayout(id, patch) {
      const { error } = await db.from("payouts").update(patch).eq("id", id);
      check("payouts update", error);
    },
    async updateUser(id, patch) {
      const { error } = await db.from("users").update(patch).eq("id", id);
      check("users update", error);
    },
    async saveLiveRate(rate) {
      const { error } = await db.from("live_rates").insert({ usd_gbp: rate.usdGbp, source: rate.source });
      check("live_rates insert", error);
    },
  };
}
