import { createClient } from "@supabase/supabase-js";
import { londonNow, type Payout } from "./money.ts";

export const supabase = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "pkce" },
});

export type HomeData = {
  userId: string;
  name: string;
  payouts: Payout[];
  live: { usdGbp: number; fetchedAt: string } | null;
  prevClose: number | null; // ECB rate of the last working day before today
  cut: number; // Stripe's learned cut, e.g. 0.0092
  cutConfirmedAt: string | null; // last time a bank amount was confirmed (monthly check)
  notifyOnWay: boolean;
  notifyLanded: boolean;
  signedInAs: string; // the Google account's email
  failedEmails: { id: string; receivedAt: string; subject: string }[]; // emails the parser couldn't read
  gmail: {
    address: string; // the Gmail the script reads
    key: string; // this user's script key (users.inbound_key)
    lastEmailAt: string | null; // newest Mercor email received
    emailCount: number;
  };
};

/** Dev only: open the app with ?demo to see Home with sample data, signed out. */
export const isDemo = () => import.meta.env.DEV && new URLSearchParams(location.search).has("demo");

/** null = signed in, but this account isn't linked to a Sola user. */
export async function loadHome(): Promise<HomeData | null> {
  // import.meta.env.DEV is inlined at build time, so production builds drop the demo data entirely.
  if (import.meta.env.DEV && isDemo()) return (await import("./demo.ts")).demo(new URLSearchParams(location.search).get("demo"));
  const today = londonNow(new Date()).date;
  const [user, payouts, live, prev, emails, failed, auth] = await Promise.all([
    supabase.from("users").select("id, name, stripe_cut, cut_confirmed_at, notify_on_way, notify_landed, inbound_address, inbound_key").maybeSingle(),
    supabase
      .from("payouts")
      .select("id, usd_cents, paid_on, expected_land_on, market_rate, rate_final, estimated_gbp_pence, actual_gbp_pence, status"),
    supabase.from("live_rates").select("usd_gbp, fetched_at").order("fetched_at", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("rates").select("usd_gbp").lt("date", today).order("date", { ascending: false }).limit(1).maybeSingle(),
    supabase.from("emails").select("received_at", { count: "exact" }).order("received_at", { ascending: false }).limit(1),
    supabase.from("emails").select("id, received_at, subject").eq("parse_status", "failed").order("received_at", { ascending: false }),
    supabase.auth.getUser(),
  ]);
  for (const r of [user, payouts, live, prev, emails, failed]) if (r.error) throw new Error(r.error.message);
  if (!user.data) return null;
  return {
    userId: user.data.id,
    name: user.data.name,
    payouts: (payouts.data ?? []).map((p) => ({ ...p, market_rate: p.market_rate == null ? null : Number(p.market_rate) })),
    live: live.data ? { usdGbp: Number(live.data.usd_gbp), fetchedAt: live.data.fetched_at } : null,
    prevClose: prev.data ? Number(prev.data.usd_gbp) : null,
    cut: Number(user.data.stripe_cut),
    cutConfirmedAt: user.data.cut_confirmed_at,
    notifyOnWay: user.data.notify_on_way,
    notifyLanded: user.data.notify_landed,
    signedInAs: auth.data.user?.email ?? "",
    failedEmails: (failed.data ?? []).map((e) => ({ id: e.id, receivedAt: e.received_at, subject: e.subject })),
    gmail: {
      address: user.data.inbound_address,
      key: user.data.inbound_key,
      lastEmailAt: emails.data?.[0]?.received_at ?? null,
      emailCount: emails.count ?? 0,
    },
  };
}

/**
 * Save what reached the bank for the deposit paid on `paidOn` (all that day's payouts).
 * Throws with the server's reason, e.g. "That's over 10% below the £139.26 it was worth".
 */
export async function confirmDeposit(paidOn: string, amountPence: number): Promise<{ cut: number | null }> {
  if (import.meta.env.DEV && isDemo()) {
    await new Promise((r) => setTimeout(r, 600));
    return { cut: 0.0093 };
  }
  const { data, error } = await supabase.functions.invoke("confirm-payout", { body: { paidOn, amountPence } });
  if (error) {
    let message = error.message;
    try {
      message = (await (error as { context: Response }).context.json()).error ?? message;
    } catch {
      // keep the generic message
    }
    throw new Error(message);
  }
  return data;
}

/** Daily ECB rates from a date, for the Insights rate chart. */
export async function loadRates(from: string): Promise<{ date: string; usdGbp: number }[]> {
  if (import.meta.env.DEV && isDemo()) return (await import("./demo.ts")).demoRates(from);
  const { data, error } = await supabase.from("rates").select("date, usd_gbp").gte("date", from).order("date");
  if (error) throw new Error(error.message);
  return (data ?? []).map((r) => ({ date: r.date, usdGbp: Number(r.usd_gbp) }));
}

/** Errors from the app's functions carry the server's reason in { error }. */
async function call<T>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    let message = error.message;
    try {
      message = (await (error as { context: Response }).context.json()).error ?? message;
    } catch {
      // keep the generic message
    }
    throw new Error(message);
  }
  return data as T;
}

/** "We couldn't read one email": give the dollar amount, or say it isn't a payout. */
export async function resolveEmail(emailId: string, usdCents: number | null): Promise<void> {
  if (import.meta.env.DEV && isDemo()) return new Promise((r) => setTimeout(r, 500));
  await call("resolve-email", usdCents == null ? { emailId, action: "not_payout" } : { emailId, action: "save", usdCents });
}

/** The two notification switches in Settings (the only columns the app may change). */
export async function setNotify(userId: string, patch: { notify_on_way?: boolean; notify_landed?: boolean }): Promise<void> {
  if (import.meta.env.DEV && isDemo()) return;
  const { error } = await supabase.from("users").update(patch).eq("id", userId);
  if (error) throw new Error(error.message);
}

/** Delete my data: everything Sola holds, and the sign-in. Signs out afterwards. */
export async function deleteMyData(): Promise<void> {
  if (import.meta.env.DEV && isDemo()) return new Promise((r) => setTimeout(r, 500));
  await call("delete-my-data", { confirm: "DELETE" });
  await supabase.auth.signOut();
}

/** The newest live rate (saved every 15 minutes by the rates job). */
export async function loadLiveRate(): Promise<HomeData["live"]> {
  if (import.meta.env.DEV && isDemo()) return null;
  const { data, error } = await supabase.from("live_rates").select("usd_gbp, fetched_at").order("fetched_at", { ascending: false }).limit(1).maybeSingle();
  if (error) throw new Error(error.message);
  return data ? { usdGbp: Number(data.usd_gbp), fetchedAt: data.fetched_at } : null;
}
