// Supabase side of notifications (Deno only): the NotifyStore and the VAPID sender.

import type { SupabaseClient } from "npm:@supabase/supabase-js@2";
import { notifyAll, type Kind, type NotifyStore, type NotifySummary } from "../../../push/notify.ts";
import { sendPush, type Subscription, type Vapid } from "../../../push/webpush.ts";
import { londonToday } from "../../../estimate/estimate.ts";

export function vapidFromEnv(): Vapid | null {
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const jwk = Deno.env.get("VAPID_PRIVATE_JWK");
  if (!publicKey || !jwk) return null;
  return { publicKey, privateJwk: JSON.parse(jwk), subject: Deno.env.get("VAPID_SUBJECT") ?? "https://sola.sola-app.workers.dev" };
}

export function supabaseNotifyStore(db: SupabaseClient): NotifyStore {
  const check = (what: string, error: { message: string } | null) => {
    if (error) throw new Error(`${what}: ${error.message}`);
  };
  return {
    async users() {
      const { data, error } = await db.from("users").select("id, notify_on_way, notify_landed");
      check("users", error);
      return data ?? [];
    },
    async payouts(userId) {
      const { data, error } = await db
        .from("payouts")
        .select("id, paid_on, usd_cents, estimated_gbp_pence, actual_gbp_pence, expected_land_on, notified_way_at, notified_landed_at")
        .eq("user_id", userId);
      check("payouts", error);
      return data ?? [];
    },
    async subscriptions(userId) {
      const { data, error } = await db.from("push_subscriptions").select("id, endpoint, p256dh, auth").eq("user_id", userId);
      check("push_subscriptions", error);
      return data ?? [];
    },
    async deleteSubscription(id) {
      const { error } = await db.from("push_subscriptions").delete().eq("id", id);
      check("push_subscriptions delete", error);
    },
    async markNotified(ids: string[], kind: Kind, at: string) {
      const { error } = await db.from("payouts").update(kind === "way" ? { notified_way_at: at } : { notified_landed_at: at }).in("id", ids);
      check("payouts notified", error);
    },
  };
}

/** Send whatever is due now. Skipped (null) until the VAPID secrets exist. */
export async function notifyDue(db: SupabaseClient, now = new Date()): Promise<NotifySummary | null> {
  const vapid = vapidFromEnv();
  if (!vapid) return null;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", hour: "2-digit", hourCycle: "h23" }).format(now));
  return notifyAll(supabaseNotifyStore(db), (sub: Subscription, payload: string) => sendPush(sub, payload, vapid), londonToday(now), hour, now);
}
