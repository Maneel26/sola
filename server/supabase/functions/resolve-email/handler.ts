// "We couldn't read one email" (build step 8). A Mercor email the parser marked
// failed is resolved by the signed-in user: either they give the dollar amount (a
// payout is created from it, paid on the email's date) or say it isn't a payout.

import { londonDate } from "../../../parser/mercor.ts";
import { CORS } from "../confirm-payout/handler.ts";

export type FailedEmail = { id: string; date_header: string; received_at: string; parse_status: string };

export interface ResolveStore {
  userForAuth(authUserId: string): Promise<string | null>;
  email(userId: string, emailId: string): Promise<FailedEmail | null>;
  /** Payout id, or null if that payout (same day, same amount) already exists. */
  insertPayout(row: { user_id: string; email_id: string; source: "mercor"; usd_cents: number; paid_on: string }): Promise<string | null>;
  markEmail(emailId: string, status: "parsed" | "not_payout", reason: string): Promise<void>;
}

export type ResolveDeps = {
  authUser(token: string): Promise<string | null>;
  store: ResolveStore;
  afterPayout(): Promise<unknown>; // estimate + notify, like a parsed email
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

export async function handleResolve(req: Request, deps: ResolveDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const authId = token ? await deps.authUser(token) : null;
  if (!authId) return json(401, { error: "Sign in again." });

  let body: { emailId?: unknown; action?: unknown; usdCents?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Body is not JSON." });
  }
  const { emailId, action, usdCents } = body;
  if (typeof emailId !== "string" || (action !== "save" && action !== "not_payout")) {
    return json(400, { error: 'Send emailId and action ("save" or "not_payout").' });
  }
  if (action === "save" && (typeof usdCents !== "number" || !Number.isInteger(usdCents) || usdCents < 100 || usdCents > 10_000_000)) {
    return json(422, { error: "Enter the dollar amount from the email, between $1 and $100,000." });
  }

  try {
    const userId = await deps.store.userForAuth(authId);
    if (!userId) return json(403, { error: "This account isn't linked to Sola." });
    const email = await deps.store.email(userId, emailId);
    if (!email) return json(404, { error: "That email isn't yours or doesn't exist." });
    if (email.parse_status !== "failed") return json(409, { error: "That email is already sorted." });

    if (action === "not_payout") {
      await deps.store.markEmail(email.id, "not_payout", "you said it isn't a payout");
      return json(200, { status: "not_payout" });
    }
    // Paid on the email's own date (London), like a parsed one; received date as a fallback.
    const paidOn = londonDate(email.date_header) ?? londonDate(email.received_at) ?? email.received_at.slice(0, 10);
    const payoutId = await deps.store.insertPayout({ user_id: userId, email_id: email.id, source: "mercor", usd_cents: usdCents as number, paid_on: paidOn });
    await deps.store.markEmail(email.id, "parsed", payoutId ? "amount entered by you" : "amount entered by you; payout already existed");
    if (payoutId) await deps.afterPayout();
    return json(payoutId ? 201 : 200, { status: payoutId ? "payout_created" : "duplicate_payout", paidOn, payoutId });
  } catch (e) {
    return json(500, { error: e instanceof Error ? e.message : String(e) });
  }
}
