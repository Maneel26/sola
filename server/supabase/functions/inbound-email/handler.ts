// Inbound email handler: the Gmail Apps Script (server/gmail-script) POSTs each Mercor email here.
// Stores the email, runs the Mercor parser, and creates a payouts row for a payout.
// Uses only web-standard APIs (Request/Response), so it runs in Deno and in Node tests;
// the database is passed in as `store`.

import { parseMercorEmail } from "../../../parser/mercor.ts";
import { htmlToText } from "../../../parser/html.ts";

/** What the Gmail script sends. */
export type InboundPayload = {
  to: string; // the Gmail address the email was read from; matched to users.inbound_address
  from: string; // From header
  subject: string;
  date: string; // Date header
  messageId?: string | null;
  text: string; // plain-text body; may be empty when the email is HTML only
  html?: string | null; // used only when text is empty
};

export type EmailRow = {
  user_id: string;
  to_address: string;
  from: string;
  subject: string;
  date_header: string;
  message_id: string | null;
  body_text: string;
  parse_status: "parsed" | "not_payout" | "failed";
  parse_reason: string | null;
};

export type PayoutRow = {
  user_id: string;
  email_id: string;
  source: "mercor";
  usd_cents: number;
  paid_on: string;
  promised_min_days: number | null;
  promised_max_days: number | null;
};

export interface Store {
  findUserIdByAddress(address: string): Promise<string | null>;
  /** The user whose personal script key this is (users.inbound_key), or null. */
  findUserByKey(key: string): Promise<{ id: string; address: string } | null>;
  insertEmail(row: EmailRow): Promise<string>; // returns the new email id
  /** Returns the new payout id, or null if this payout already exists. */
  insertPayout(row: PayoutRow): Promise<string | null>;
}

export type Outcome =
  | { status: "payout_created"; emailId: string; payoutId: string }
  | { status: "duplicate_payout"; emailId: string }
  | { status: "not_payout"; emailId: string; reason: string }
  | { status: "failed"; emailId: string; reason: string }
  | { status: "unknown_recipient" }
  | { status: "wrong_gmail"; reason: string }
  | { status: "unauthorized" }
  | { status: "bad_request"; reason: string }
  | { status: "error"; reason: string };

const MAX_BODY_CHARS = 200_000; // Mercor's email is ~1 KB; anything this big isn't a payout email

const json = (status: number, body: Outcome) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

/** Length-safe constant-time string comparison for the shared secret. */
function secretMatches(given: string | null, expected: string): boolean {
  if (!given || !expected) return false;
  let diff = given.length ^ expected.length;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ (given.charCodeAt(i) || 0);
  return diff === 0;
}

/** Bare lower-case address from "Name <a@b.c>" or "a@b.c". */
export function bareAddress(raw: string): string {
  return (raw.match(/<([^>]+)>/)?.[1] ?? raw).trim().toLowerCase();
}

function readPayload(body: unknown): InboundPayload | string {
  if (typeof body !== "object" || body === null) return "body must be a JSON object";
  const b = body as Record<string, unknown>;
  for (const key of ["to", "from", "subject", "date", "text"]) {
    if (typeof b[key] !== "string") return `missing or non-string "${key}"`;
  }
  const html = typeof b.html === "string" ? b.html : "";
  const text = (b.text as string).trim() ? (b.text as string) : htmlToText(html);
  if (text.length > MAX_BODY_CHARS) return "body too large";
  return {
    to: b.to as string,
    from: b.from as string,
    subject: b.subject as string,
    date: b.date as string,
    messageId: typeof b.messageId === "string" ? b.messageId : null,
    text,
  };
}

export type Deps = {
  secret: string;
  store: Store;
  /** Runs after a new payout is saved (estimates it). A failure is logged, never returned:
   *  the payout is already stored and the hourly rates job will estimate it. */
  afterPayout?: () => Promise<unknown>;
  log?: (msg: string) => void;
};

export async function handleInbound(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== "POST") return json(405, { status: "bad_request", reason: "POST only" });
  // Two ways in: the server-wide secret (the first script, set up by hand), or a
  // user's own key (the script the app hands out, step 5). A key also says whose
  // payouts these are, so it must come from that user's Gmail.
  const given = req.headers.get("x-sola-secret");
  let keyUser: { id: string; address: string } | null = null;
  if (!secretMatches(given, deps.secret)) {
    if (!given || given.length < 32) return json(401, { status: "unauthorized" });
    try {
      keyUser = await deps.store.findUserByKey(given);
    } catch (e) {
      return json(500, { status: "error", reason: e instanceof Error ? e.message : String(e) });
    }
    if (!keyUser) return json(401, { status: "unauthorized" });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, { status: "bad_request", reason: "body is not JSON" });
  }
  const payload = readPayload(body);
  if (typeof payload === "string") return json(400, { status: "bad_request", reason: payload });

  try {
    const to = bareAddress(payload.to);
    if (keyUser && to !== keyUser.address) {
      return json(409, { status: "wrong_gmail", reason: `this script's key belongs to ${keyUser.address}, but it runs in ${to}` });
    }
    const userId = keyUser?.id ?? (await deps.store.findUserIdByAddress(to));
    // Unknown or deleted user: store nothing. The script retries later.
    if (!userId) return json(404, { status: "unknown_recipient" });

    const parsed = parseMercorEmail(payload);
    const emailId = await deps.store.insertEmail({
      user_id: userId,
      to_address: to,
      from: payload.from,
      subject: payload.subject,
      date_header: payload.date,
      message_id: payload.messageId ?? null,
      body_text: payload.text,
      parse_status: parsed.kind === "payout" ? "parsed" : parsed.kind,
      parse_reason: parsed.kind === "payout" ? null : parsed.reason,
    });

    if (parsed.kind === "not_payout") return json(200, { status: "not_payout", emailId, reason: parsed.reason });
    if (parsed.kind === "failed") return json(200, { status: "failed", emailId, reason: parsed.reason });

    const payoutId = await deps.store.insertPayout({
      user_id: userId,
      email_id: emailId,
      source: parsed.source,
      usd_cents: parsed.usdCents,
      paid_on: parsed.paidOn,
      promised_min_days: parsed.promisedBusinessDays?.min ?? null,
      promised_max_days: parsed.promisedBusinessDays?.max ?? null,
    });
    if (!payoutId) return json(200, { status: "duplicate_payout", emailId });
    if (deps.afterPayout) {
      try {
        await deps.afterPayout();
      } catch (e) {
        (deps.log ?? console.error)(`estimate after payout failed: ${e instanceof Error ? e.message : String(e)}`);
      }
    }
    return json(201, { status: "payout_created", emailId, payoutId });
  } catch (e) {
    // 500: the script keeps the email and tries again on its next run.
    return json(500, { status: "error", reason: e instanceof Error ? e.message : String(e) });
  }
}
