import { test } from "node:test";
import assert from "node:assert/strict";
import { htmlToText } from "./html.ts";
import { parseMercorEmail } from "./mercor.ts";

test("htmlToText: blocks become lines, scripts and styles dropped", () => {
  assert.equal(htmlToText("<style>p{}</style><p>a</p><p>b<br>c</p><script>x()</script>"), "a\nb\nc");
});

test("htmlToText: entities decoded, unknown ones left alone", () => {
  assert.equal(htmlToText("&#36;3 &amp; &#x24;4&nbsp;USD &ndash; &pound;5"), "$3 & $4 USD – &pound;5");
});

test("HTML-only Mercor email parses after conversion", () => {
  const html = `<html><head><style>p{color:red}</style></head><body><table><tr><td><p>Hi Alex Morgan,</p><p>Your payout of <b>&#36;1,234.56&nbsp;USD</b> is on its way. Funds should appear in your account within 3&ndash;5 business days.</p></td></tr></table></body></html>`;
  const r = parseMercorEmail({ from: "Mercor <team@mercor.com>", subject: "Payout Notification from Mercor", date: "Wed, 4 Nov 2026 17:12:00 +0000", text: htmlToText(html) });
  assert.deepEqual(r, { kind: "payout", source: "mercor", usdCents: 123456, paidOn: "2026-11-04", promisedBusinessDays: { min: 3, max: 5 } });
});
