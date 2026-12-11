import { test } from "node:test";
import assert from "node:assert/strict";
import { createECDH, randomBytes } from "node:crypto";
import ece from "http_ece";
import { b64url, encrypt, fromB64url, generateVapid, sendPush, vapidAuth } from "./webpush.ts";

/** A browser-side subscription: its private key stays here so the test can decrypt. */
function fakeBrowser() {
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const auth = randomBytes(16);
  return {
    ecdh, auth,
    sub: { endpoint: "https://web.push.apple.com/QGuQyavXut", p256dh: b64url(ecdh.getPublicKey()), auth: b64url(auth) },
  };
}

test("base64url round trip", () => {
  const bytes = Uint8Array.from([0, 1, 250, 251, 252, 253, 254, 255]);
  assert.deepEqual(fromB64url(b64url(bytes)), bytes);
  assert.ok(!/[+/=]/.test(b64url(bytes)));
});

test("an independent library decrypts what Sola encrypts", async () => {
  const b = fakeBrowser();
  const message = JSON.stringify({ title: "Mercor paid $326", body: "About £240.55 lands in your bank on Friday." });
  const body = await encrypt(b.sub, message);
  const plain = ece.decrypt(Buffer.from(body), { version: "aes128gcm", privateKey: b.ecdh, authSecret: b.auth });
  assert.equal(plain.toString("utf8"), message);
});

test("the VAPID token is signed by the key it names and aimed at the push service", async () => {
  const vapid = await generateVapid("https://sola.sola-app.workers.dev");
  const header = await vapidAuth("https://web.push.apple.com/QGuQyavXut", vapid, Date.UTC(2026, 10, 9, 12));
  const [, token, key] = header.match(/^vapid t=([^,]+), k=(.+)$/)!;
  assert.equal(key, vapid.publicKey);
  const [h, c, s] = token.split(".");
  const claims = JSON.parse(new TextDecoder().decode(fromB64url(c)));
  assert.deepEqual(claims, { aud: "https://web.push.apple.com", exp: Date.UTC(2026, 10, 9, 12) / 1000 + 43200, sub: "https://sola.sola-app.workers.dev" });
  const pub = await crypto.subtle.importKey("raw", fromB64url(vapid.publicKey), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, fromB64url(s), new TextEncoder().encode(`${h}.${c}`));
  assert.ok(ok);
});

test("sendPush posts the right headers and spots dead subscriptions", async () => {
  const b = fakeBrowser();
  const vapid = await generateVapid("https://sola.sola-app.workers.dev");
  const seen: RequestInit[] = [];
  const fakeFetch = (status: number) => (async (_: string, init: RequestInit) => { seen.push(init); return new Response(null, { status }); }) as typeof fetch;

  assert.deepEqual(await sendPush(b.sub, "hi", vapid, fakeFetch(201)), { ok: true, gone: false, status: 201 });
  const h = seen[0].headers as Record<string, string>;
  assert.equal(h["content-encoding"], "aes128gcm");
  assert.match(h.authorization, /^vapid t=.+, k=/);
  assert.equal(h.ttl, "86400");
  assert.deepEqual(await sendPush(b.sub, "hi", vapid, fakeFetch(410)), { ok: false, gone: true, status: 410 });
  assert.deepEqual(await sendPush(b.sub, "hi", vapid, fakeFetch(500)), { ok: false, gone: false, status: 500 });
});
