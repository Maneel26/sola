// "Delete my data" (build step 8): removes the signed-in user's Sola row, which takes
// their payouts, emails and notification devices with it (on delete cascade), then
// their sign-in account. Needs {"confirm": "DELETE"} so it can't happen by accident.
// Their Gmail script then gets "unknown recipient" and sends nothing more; removing
// the script's trigger stops it running at all.

import { CORS } from "../confirm-payout/handler.ts";

export type DeleteDeps = {
  authUser(token: string): Promise<string | null>;
  userForAuth(authUserId: string): Promise<string | null>;
  deleteUserRow(userId: string): Promise<void>;
  deleteAuthUser(authUserId: string): Promise<void>;
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

export async function handleDelete(req: Request, deps: DeleteDeps): Promise<Response> {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "";
  const authId = token ? await deps.authUser(token) : null;
  if (!authId) return json(401, { error: "Sign in again." });
  const body = await req.json().catch(() => ({}));
  if (body?.confirm !== "DELETE") return json(400, { error: 'Send {"confirm": "DELETE"}.' });

  try {
    const userId = await deps.userForAuth(authId);
    if (userId) await deps.deleteUserRow(userId);
    await deps.deleteAuthUser(authId);
    return json(200, { deleted: true });
  } catch (e) {
    return json(500, { error: e instanceof Error ? e.message : String(e) });
  }
}
