// Supabase Edge Function entry point (Deno). Deploy with:
//   supabase functions deploy inbound-email --no-verify-jwt
// Secrets: INBOUND_SECRET (shared with the Gmail script). SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY are provided by Supabase automatically.

import { createClient } from "npm:@supabase/supabase-js@2";
import { handleInbound, type Store } from "./handler.ts";
import { refreshEstimates } from "../../../estimate/refresh.ts";
import { httpRateSource } from "../../../estimate/sources.ts";
import { supabaseEstimateStore } from "../_shared/estimate-store.ts";
import { notifyDue } from "../_shared/notify.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

const store: Store = {
  async findUserIdByAddress(address) {
    const { data, error } = await db.from("users").select("id").eq("inbound_address", address).maybeSingle();
    if (error) throw new Error(`users lookup: ${error.message}`);
    return data?.id ?? null;
  },
  async findUserByKey(key) {
    const { data, error } = await db.from("users").select("id, inbound_address").eq("inbound_key", key).maybeSingle();
    if (error) throw new Error(`users key lookup: ${error.message}`);
    return data ? { id: data.id, address: data.inbound_address } : null;
  },
  async insertEmail(row) {
    const { data, error } = await db.from("emails").insert(row).select("id").single();
    if (error) throw new Error(`emails insert: ${error.message}`);
    return data.id;
  },
  async insertPayout(row) {
    // ignoreDuplicates turns this into INSERT ... ON CONFLICT DO NOTHING: a re-forwarded
    // payout returns no row instead of an error.
    const { data, error } = await db
      .from("payouts")
      .upsert(row, { onConflict: "user_id,source,paid_on,usd_cents", ignoreDuplicates: true })
      .select("id");
    if (error) throw new Error(`payouts insert: ${error.message}`);
    return data?.[0]?.id ?? null;
  },
};

Deno.serve((req) =>
  handleInbound(req, {
    secret: Deno.env.get("INBOUND_SECRET") ?? "",
    store,
    // Estimate the new payout straight away (step 3), then send "On its way" (step 6).
    afterPayout: async () => {
      await refreshEstimates(supabaseEstimateStore(db), httpRateSource(), new Date());
      const sent = await notifyDue(db);
      if (sent) console.log(JSON.stringify({ notify: sent }));
    },
  })
);
