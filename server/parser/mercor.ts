// Mercor payout email parser.
// Pure TypeScript with no Node or Deno APIs, so the same file runs in tests (Node)
// and in the Supabase Edge Function (Deno).

export type InboundEmail = {
  from: string; // raw From header, e.g. "Mercor <team@mercor.com>"
  subject: string;
  date: string; // raw Date header (RFC 2822 or ISO)
  text: string; // plain-text body
};

export type ParseResult =
  | {
      kind: "payout";
      source: "mercor";
      usdCents: number; // 753 USD -> 75300
      paidOn: string; // YYYY-MM-DD in Europe/London
      promisedBusinessDays: { min: number; max: number } | null;
    }
  | { kind: "not_payout"; reason: string }
  | { kind: "failed"; reason: string };

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// Matches "payout of $753 USD", "payout of $1,234.56", "payout of $ 188.00 USD"
const AMOUNT = /payout\s+of\s+\$\s?([0-9][0-9,]*(?:\.[0-9]{1,2})?)\s*(?:USD)?/i;
// Wording that marks a payout email at all, even if the amount can't be read
const PAYOUT_HINT = /your\s+payout|payout\s+notification|payout\s+of/i;
const PROMISE = /within\s+(\d+)\s*[–—-]\s*(\d+)\s+business\s+days/i;

const isMercor = (from: string) => /@mercor\.com\b/i.test(from);

/** Pull the original From / Date / Subject out of a manually forwarded email body. */
function forwardedHeaders(text: string): Partial<InboundEmail> | null {
  const block = text.match(/-{5,}\s*Forwarded message\s*-{5,}([\s\S]{0,600})/i);
  if (!block) return null;
  const get = (name: string) => block[1].match(new RegExp(`^\\s*${name}:\\s*(.+)$`, "im"))?.[1]?.trim();
  return { from: get("From"), date: get("Date"), subject: get("Subject") };
}

/** Convert a cents-safe decimal string like "1,234.56" to integer cents. */
export function toCents(raw: string): number | null {
  const clean = raw.replace(/,/g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(clean)) return null;
  const [whole, frac = ""] = clean.split(".");
  return Number(whole) * 100 + Number((frac + "00").slice(0, 2));
}

/** Calendar date (YYYY-MM-DD) in Europe/London for a header date string. */
export function londonDate(raw: string): string | null {
  // Gmail-style "Wed, Oct 28, 2026 at 5:37 PM" or "Oct 28, 2026, 5:37 PM": read the date part directly.
  const human = raw.match(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/);
  if (human && !/[+-]\d{4}\b|GMT|UTC|Z\b/.test(raw)) {
    const m = MONTHS.indexOf(human[1].toLowerCase());
    if (m >= 0) return `${human[3]}-${String(m + 1).padStart(2, "0")}-${human[2].padStart(2, "0")}`;
  }
  const t = Date.parse(raw.replace(/\s+at\s+/i, " "));
  if (Number.isNaN(t)) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date(t));
  const v = (type: string) => parts.find((p) => p.type === type)?.value;
  return `${v("year")}-${v("month")}-${v("day")}`;
}

export function parseMercorEmail(email: InboundEmail): ParseResult {
  // An auto-forwarded email keeps Mercor as the sender; a manually forwarded one carries it in the body.
  let { from, date, subject } = email;
  if (!isMercor(from)) {
    const fwd = forwardedHeaders(email.text);
    if (!fwd?.from || !isMercor(fwd.from)) return { kind: "not_payout", reason: "not from mercor.com" };
    from = fwd.from;
    date = fwd.date ?? date;
    subject = fwd.subject ?? subject;
  }

  const haystack = `${subject}\n${email.text}`;
  if (!PAYOUT_HINT.test(haystack)) return { kind: "not_payout", reason: "mercor email without payout wording" };

  const amount = haystack.match(AMOUNT);
  if (!amount) return { kind: "failed", reason: "payout wording found but no dollar amount" };
  const usdCents = toCents(amount[1]);
  if (usdCents === null || usdCents === 0) return { kind: "failed", reason: `unreadable amount "${amount[1]}"` };

  const paidOn = londonDate(date);
  if (!paidOn) return { kind: "failed", reason: `unreadable date "${date}"` };

  const promise = haystack.match(PROMISE);
  return {
    kind: "payout",
    source: "mercor",
    usdCents,
    paidOn,
    promisedBusinessDays: promise ? { min: Number(promise[1]), max: Number(promise[2]) } : null,
  };
}
