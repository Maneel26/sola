import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fillScript } from "./fill-script.ts";

const code = readFileSync(new URL("../../../server/gmail-script/Code.js", import.meta.url), "utf8");

test("fills the real script's slot", () => {
  const out = fillScript(code, "https://x.supabase.co/functions/v1/inbound-email", "abc123");
  assert.match(out, /var SOLA = \{ url: "https:\/\/x\.supabase\.co\/functions\/v1\/inbound-email", key: "abc123" \};/);
  assert.equal(out.length - code.length, "https://x.supabase.co/functions/v1/inbound-email".length + "abc123".length);
});

test("refuses a script without the slot", () => {
  assert.throws(() => fillScript("function setup() {}", "u", "k"), /no SOLA slot/);
});
