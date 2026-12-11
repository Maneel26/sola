// Hourly job (pg_cron → pg_net POST): fetches ECB and live rates, brings every
// payout's estimate, land date and status up to date, then sends due notifications.
// Deploy: supabase functions deploy rates-job --no-verify-jwt --use-api
// Auth: the same x-sola-secret header as inbound-email (INBOUND_SECRET).

import { createClient } from "npm:@supabase/supabase-js@2";
import { refreshEstimates } from "../../../estimate/refresh.ts";
import { httpRateSource } from "../../../estimate/sources.ts";
import { supabaseEstimateStore } from "../_shared/estimate-store.ts";
import { notifyDue } from "../_shared/notify.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const secret = Deno.env.get("INBOUND_SECRET") ?? "";

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const given = req.headers.get("x-sola-secret") ?? "";
  let diff = given.length ^ secret.length;
  for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
  if (!secret || diff !== 0) return new Response(JSON.stringify({ status: "unauthorized" }), { status: 401 });

  try {
    const summary = await refreshEstimates(supabaseEstimateStore(db), httpRateSource(), new Date(), { live: true });
    // "Should be in your bank" from 9:00 on the land day (and any "On its way" still owed).
    let notify: unknown = null;
    try {
      notify = await notifyDue(db);
    } catch (e) {
      notify = { error: e instanceof Error ? e.message : String(e) };
    }
    console.log(JSON.stringify({ ...summary, notify }));
    return new Response(JSON.stringify({ ...summary, notify }), { headers: { "content-type": "application/json" } });
  } catch (e) {
    const reason = e instanceof Error ? e.message : String(e);
    console.error(reason);
    return new Response(JSON.stringify({ status: "error", reason }), { status: 500 });
  }
});
