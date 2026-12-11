// "How much reached your bank?" (build step 5). The signed-in user confirms one bank
// deposit: every payout of theirs paid on that day. The amount is checked, split
// across those payouts, saved as actual_gbp_pence, and the cut is learned again.
// Web-standard TypeScript; the database is passed in.

import { checkAmount, splitDeposit, type ConfirmTarget } from "../../../estimate/confirm.ts";

export interface ConfirmStore {
  /** Sola user id for a signed-in Supabase Auth user, or null. */
  userForAuth(authUserId: string): Promise<string | null>;
  payoutsOn(userId: string, paidOn: string): Promise<ConfirmTarget[]>;
  saveActual(payoutId: string, pence: number): Promise<void>;
  markConfirmed(userId: string): Promise<void>;
}

export type ConfirmDeps = {
  /** The Supabase Auth user id for a request's bearer token, or null. */
  authUser(token: string): Promise<string | null>;
  store: ConfirmStore;
  /** Re-learns the cut and redoes estimates; returns the user's new cut. */
  refresh(userId: string): Promise<number | null>;
};

export const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization, x-client-info, apikey, content-type",
  "access-control-allow-methods": "POST, OPTIONS",
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

export async function handleConfirm(req: Request, deps: ConfirmDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "POST only" });

  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const authId = token ? await deps.authUser(token) : null;
  if (!authId) return json(401, { error: "Sign in again." });

  let body: { paidOn?: unknown; amountPence?: unknown };
  try {
    body = await req.json();
  } catch {
    return json(400, { error: "Body is not JSON." });
  }
  const { paidOn, amountPence } = body;
  if (typeof paidOn !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || typeof amountPence !== "number") {
    return json(400, { error: "Send paidOn (YYYY-MM-DD) and amountPence." });
  }

  try {
    const userId = await deps.store.userForAuth(authId);
    if (!userId) return json(403, { error: "This account isn't linked to Sola." });
    const payouts = await deps.store.payoutsOn(userId, paidOn);
    if (payouts.length === 0) return json(404, { error: "No payout on that day." });

    const problem = checkAmount(payouts, amountPence);
    if (problem) return json(422, { error: problem });

    const split = splitDeposit(payouts, amountPence);
    for (const s of split) await deps.store.saveActual(s.id, s.pence);
    await deps.store.markConfirmed(userId);
    const cut = await deps.refresh(userId);
    return json(200, { saved: split, cut });
  } catch (e) {
    return json(500, { error: e instanceof Error ? e.message : String(e) });
  }
}
