// Runs the Apps Script in Node with fake Gmail / UrlFetch / Properties services, then
// feeds what it would send through the real Edge Function handler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { handleInbound, type Store, type PayoutRow } from "../supabase/functions/inbound-email/handler.ts";

const code = readFileSync(new URL("./Code.js", import.meta.url), "utf8");
const real = readFileSync(new URL("../fixtures/mercor-2026-10-28.txt", import.meta.url), "utf8");
const ME = "alex@gmail.com";
const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64url");

type Part = { mimeType: string; filename?: string; body?: { data?: unknown }; parts?: Part[]; headers?: { name: string; value: string }[] };
const msg = (id: string, date: string, subject: string, payload: Part) => ({
  id, internalDate: String(Date.parse(date)),
  payload: { ...payload, headers: [
    { name: "From", value: "Mercor <team@mercor.com>" }, { name: "Subject", value: subject },
    { name: "Date", value: date }, { name: "Message-ID", value: `<${id}@mercor.com>` },
  ] },
});

const MESSAGES = [
  // Normal multipart/alternative with a text part.
  msg("m1", "Wed, 28 Oct 2026 17:37:00 +0000", "Payout Notification from Mercor", { mimeType: "multipart/alternative", parts: [
    { mimeType: "text/plain", filename: "", body: { data: b64(real) } },
    { mimeType: "text/html", filename: "", body: { data: b64(`<p>${real}</p>`) } },
  ] }),
  // HTML only.
  msg("m2", "Wed, 4 Nov 2026 17:12:00 +0000", "Payout Notification from Mercor", { mimeType: "text/html", filename: "",
    body: { data: b64("<p>Hi Alex,</p><p>Your payout of <b>&#36;188&nbsp;USD</b> is on its way. Funds should appear within 3&ndash;5 business days.</p>") } }),
  // Nested multipart with an attachment; body handed over as bytes instead of base64.
  msg("m3", "Wed, 11 Nov 2026 17:05:00 +0000", "Payout Notification from Mercor", { mimeType: "multipart/mixed", parts: [
    { mimeType: "multipart/alternative", parts: [
      { mimeType: "text/plain", filename: "", body: { data: Array.from(new Int8Array(Buffer.from(real.replace("$753", "$326")))) } },
    ] },
    { mimeType: "text/plain", filename: "notes.txt", body: { data: b64("Your payout of $9999 USD") } },
  ] }),
  // Mercor email that matches the search but isn't a payout.
  msg("m4", "Thu, 5 Nov 2026 10:00:00 +0000", "Mercor intros", { mimeType: "text/plain", filename: "", body: { data: b64("Earn more through Mercor intros. Referral payouts are sent weekly.") } }),
];

function fakeGoogle(respond: (body: any) => number) {
  const props = new Map<string, string>([["SOLA_URL", "https://x.supabase.co/functions/v1/inbound-email"], ["SOLA_SECRET", "s3cret"]]);
  const sent: any[] = [];
  const queries: string[] = [];
  let triggers: string[] = ["checkMail"];
  const ctx = vm.createContext({
    console: { log() {} },
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k: string) => props.get(k) ?? null, setProperty: (k: string, v: string) => props.set(k, v) }) },
    Gmail: { Users: {
      getProfile: () => ({ emailAddress: ME }),
      Messages: {
        list: (_: string, o: { q: string }) => { queries.push(o.q); return { messages: MESSAGES.map((m) => ({ id: m.id })) }; },
        get: (_: string, id: string) => MESSAGES.find((m) => m.id === id),
      },
    } },
    Utilities: {
      base64DecodeWebSafe: (s: string) => Array.from(new Int8Array(Buffer.from(s, "base64url"))), // Apps Script bytes are signed
      newBlob: (bytes: number[]) => ({ getDataAsString: () => Buffer.from(new Int8Array(bytes).buffer).toString("utf8") }),
    },
    UrlFetchApp: { fetch: (url: string, o: any) => {
      const body = JSON.parse(o.payload);
      sent.push({ url, secret: o.headers["x-sola-secret"], body });
      const c = respond(body);
      return { getResponseCode: () => c, getContentText: () => "{}" };
    } },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((h) => ({ getHandlerFunction: () => h, h })),
      deleteTrigger: (t: { h: string }) => { triggers = triggers.filter((x) => x !== t.h); },
      newTrigger: (h: string) => ({ timeBased: () => ({ everyMinutes: (n: number) => ({ create: () => { assert.equal(n, 5); triggers.push(h); } }) }) }),
    },
  });
  vm.runInContext(code, ctx);
  return { ctx, run: (fn: string) => vm.runInContext(`${fn}()`, ctx), props, sent, queries, triggers: () => triggers };
}

function memoryStore() {
  const payouts: PayoutRow[] = [];
  let n = 0;
  const store: Store = {
    async findUserIdByAddress(a) { return a === ME ? "user-1" : null; },
    async insertEmail() { return `email-${++n}`; },
    async insertPayout(r) {
      if (payouts.some((p) => p.paid_on === r.paid_on && p.usd_cents === r.usd_cents)) return null;
      payouts.push(r); return `payout-${payouts.length}`;
    },
  };
  return { store, payouts };
}

test("first run sends past payouts; the handler turns them into payouts rows", async () => {
  const g = fakeGoogle(() => 201);
  const counts = g.run("setup");
  assert.deepEqual({ ...counts }, { sent: 4, skipped: 0, retryLater: 0 });
  assert.deepEqual(g.triggers(), ["checkMail"]); // old trigger replaced, not duplicated
  assert.equal(g.queries[0], 'from:mercor.com subject:"Payout Notification"'); // no date limit on the first run
  assert.equal(g.props.get("backfilled"), "yes");
  assert.equal(g.sent[0].secret, "s3cret");
  assert.equal(g.sent[0].body.to, ME);
  assert.equal(g.sent[0].body.date, "Wed, 28 Oct 2026 17:37:00 +0000");

  const { store, payouts } = memoryStore();
  const outcomes = [];
  for (const s of g.sent) {
    const res = await handleInbound(new Request(s.url, { method: "POST", headers: { "x-sola-secret": "s3cret" }, body: JSON.stringify(s.body) }), { secret: "s3cret", store });
    outcomes.push((await res.json()).status);
  }
  assert.deepEqual(outcomes, ["payout_created", "payout_created", "payout_created", "not_payout"]);
  assert.deepEqual(payouts.map((p) => [p.usd_cents, p.paid_on]), [[75300, "2026-10-28"], [18800, "2026-11-04"], [32600, "2026-11-11"]]);
});

test("later runs look back 30 days and skip what was already sent", () => {
  const g = fakeGoogle(() => 201);
  g.run("checkMail");
  const counts = g.run("checkMail");
  assert.deepEqual({ ...counts }, { sent: 0, skipped: 4, retryLater: 0 });
  assert.equal(g.queries[1], 'from:mercor.com subject:"Payout Notification" newer_than:30d');
  assert.equal(g.sent.length, 4);
});

test("server errors are retried next run; a 400 is not", () => {
  let code = 500;
  const g = fakeGoogle((b) => (b.subject === "Mercor intros" ? 400 : code));
  assert.deepEqual({ ...g.run("checkMail") }, { sent: 1, skipped: 0, retryLater: 3 });
  assert.equal(g.props.get("backfilled"), undefined); // first run not finished, keep full search
  code = 201;
  assert.deepEqual({ ...g.run("checkMail") }, { sent: 3, skipped: 1, retryLater: 0 });
  assert.equal(g.queries[1], 'from:mercor.com subject:"Payout Notification"');
  assert.equal(g.props.get("backfilled"), "yes");
});

test("missing settings stop the script with a clear message", () => {
  const g = fakeGoogle(() => 201);
  g.props.delete("SOLA_SECRET");
  assert.throws(() => g.run("setup"), /Copy the script again from the Sola app/);
});

test("a script copied from the app works with no script properties", () => {
  const filled = code.replace('var SOLA = { url: "", key: "" };', 'var SOLA = { url: "https://x.supabase.co/functions/v1/inbound-email", key: "my-own-key" };');
  assert.notEqual(filled, code);
  const g = fakeGoogle(() => 201);
  g.props.delete("SOLA_URL");
  g.props.delete("SOLA_SECRET");
  vm.runInContext(filled, g.ctx);
  g.run("checkMail");
  assert.equal(g.sent[0].secret, "my-own-key");
  assert.equal(g.sent[0].url, "https://x.supabase.co/functions/v1/inbound-email");
});
