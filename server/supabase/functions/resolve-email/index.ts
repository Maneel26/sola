// Deploy: supabase functions deploy resolve-email --no-verify-jwt --use-api (checks the token itself)
import { createClient } from "npm:@supabase/supabase-js@2";
import { handleResolve } from "./handler.ts";
import { authUserFor, solaUserFor } from "../_shared/user-auth.ts";
import { refreshEstimates } from "../../../estimate/refresh.ts";
import { httpRateSource } from "../../../estimate/sources.ts";
import { supabaseEstimateStore } from "../_shared/estimate-store.ts";
import { notifyDue } from "../_shared/notify.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

Deno.serve((req) =>
  handleResolve(req, {
    authUser: authUserFor(db),
    store: {
      userForAuth: solaUserFor(db),
      async email(userId, emailId) {
        const { data, error } = await db.from("emails").select("id, date_header, received_at, parse_status").eq("user_id", userId).eq("id", emailId).maybeSingle();
        if (error) throw new Error(`emails: ${error.message}`);
        return data;
      },
      async insertPayout(row) {
        const { data, error } = await db.from("payouts").upsert(row, { onConflict: "user_id,source,paid_on,usd_cents", ignoreDuplicates: true }).select("id");
        if (error) throw new Error(`payouts insert: ${error.message}`);
        return data?.[0]?.id ?? null;
      },
      async markEmail(id, status, reason) {
        const { error } = await db.from("emails").update({ parse_status: status, parse_reason: reason }).eq("id", id);
        if (error) throw new Error(`emails update: ${error.message}`);
      },
    },
    async afterPayout() {
      await refreshEstimates(supabaseEstimateStore(db), httpRateSource(), new Date());
      await notifyDue(db);
    },
  })
);
