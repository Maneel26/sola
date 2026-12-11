// Called by the app's confirm sheet with the signed-in user's token.
// Deploy: supabase functions deploy confirm-payout --use-api   (JWT checked by Supabase)

import { createClient } from "npm:@supabase/supabase-js@2";
import { handleConfirm } from "./handler.ts";
import { refreshEstimates } from "../../../estimate/refresh.ts";
import { httpRateSource } from "../../../estimate/sources.ts";
import { supabaseEstimateStore } from "../_shared/estimate-store.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const fail = (what: string, error: { message: string } | null) => {
  if (error) throw new Error(`${what}: ${error.message}`);
};

Deno.serve((req) =>
  handleConfirm(req, {
    async authUser(token) {
      const { data, error } = await db.auth.getUser(token);
      return error || !data.user ? null : data.user.id;
    },
    store: {
      async userForAuth(authId) {
        const { data, error } = await db.from("users").select("id").eq("auth_user_id", authId).maybeSingle();
        fail("users", error);
        return data?.id ?? null;
      },
      async payoutsOn(userId, paidOn) {
        const { data, error } = await db.from("payouts").select("id, usd_cents, market_rate").eq("user_id", userId).eq("paid_on", paidOn);
        fail("payouts", error);
        return (data ?? []).map((p) => ({ ...p, market_rate: p.market_rate == null ? null : Number(p.market_rate) }));
      },
      async saveActual(id, pence) {
        const { error } = await db.from("payouts").update({ actual_gbp_pence: pence, status: "landed" }).eq("id", id);
        fail("payouts update", error);
      },
      async markConfirmed(userId) {
        const { error } = await db.from("users").update({ cut_confirmed_at: new Date().toISOString() }).eq("id", userId);
        fail("users update", error);
      },
    },
    async refresh(userId) {
      const summary = await refreshEstimates(supabaseEstimateStore(db), httpRateSource(), new Date());
      return summary.cuts[userId] ?? null;
    },
  })
);
