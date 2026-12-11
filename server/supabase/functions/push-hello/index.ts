// Called by the app right after notifications are turned on: sends "Notifications are
// on" to every device of the signed-in user, which proves the whole path works.
// Deploy: supabase functions deploy push-hello --no-verify-jwt --use-api (checks the token itself)
//
// Test mode (server only): with header x-sola-secret = INBOUND_SECRET and body
// {"sample": "way" | "landed"}, it sends a sample of that real notification, built by
// the same code the live job uses, to every subscribed device, marked "Test".

import { createClient } from "npm:@supabase/supabase-js@2";
import { CORS } from "../confirm-payout/handler.ts";
import { sendPush } from "../../../push/webpush.ts";
import { vapidFromEnv } from "../_shared/notify.ts";
import { deposits, landedMessage, wayMessage } from "../../../push/notify.ts";
import { addUkWorkingDays, londonToday } from "../../../estimate/estimate.ts";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const secret = Deno.env.get("INBOUND_SECRET") ?? "";
  const given = req.headers.get("x-sola-secret") ?? "";
  let diff = given.length ^ secret.length;
  for (let i = 0; i < secret.length; i++) diff |= secret.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
  if (secret && given && diff === 0) return sample(req);

  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const { data: auth } = token ? await db.auth.getUser(token) : { data: { user: null } };
  if (!auth.user) return json(401, { error: "Sign in again." });

  const vapid = vapidFromEnv();
  if (!vapid) return json(503, { error: "Notifications aren't set up on the server yet." });
  const { data: user } = await db.from("users").select("id").eq("auth_user_id", auth.user.id).maybeSingle();
  if (!user) return json(403, { error: "This account isn't linked to Sola." });
  const { data: subs, error } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", user.id);
  if (error) return json(500, { error: error.message });

  const payload = JSON.stringify({
    title: "Notifications are on",
    body: "Sola will tell you when Mercor pays and when the money should be in your bank.",
    tag: "hello",
    url: "/",
  });
  let delivered = 0;
  const results = [];
  for (const s of subs ?? []) {
    const r = await sendPush(s, payload, vapid);
    if (r.ok) delivered++;
    if (r.gone) await db.from("push_subscriptions").delete().eq("id", s.id);
    results.push({ host: new URL(s.endpoint).host, status: r.status });
  }
  return json(delivered > 0 ? 200 : 502, { delivered, results });
});

/** Server-only: send a sample "way" or "landed" notification, marked Test, to every device. */
async function sample(req: Request): Promise<Response> {
  const vapid = vapidFromEnv();
  if (!vapid) return json(503, { error: "no VAPID keys" });
  const { sample: kind } = await req.json().catch(() => ({}));
  if (kind !== "way" && kind !== "landed") return json(400, { error: 'body must be {"sample": "way" | "landed"}' });
  const today = londonToday(new Date());
  const [d] = deposits([{
    id: "sample", paid_on: today, usd_cents: 32600, estimated_gbp_pence: 24055, actual_gbp_pence: null,
    expected_land_on: addUkWorkingDays(today, 2), notified_way_at: null, notified_landed_at: null,
  }]);
  const m = kind === "way" ? wayMessage(d, today) : landedMessage(d, false);
  const payload = JSON.stringify({ ...m, title: `Test · ${m.title}`, tag: `test-${kind}` });
  const { data: subs, error } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth");
  if (error) return json(500, { error: error.message });
  const results = [];
  for (const s of subs ?? []) results.push((await sendPush(s, payload, vapid)).status);
  return json(200, { sent: JSON.parse(payload), results });
}
