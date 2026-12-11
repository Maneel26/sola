import { test } from "node:test";
import assert from "node:assert/strict";
import { due, notifyAll, whenLabel, type NotifyPayout, type NotifyStore, type Kind } from "./notify.ts";

const USER = { id: "u1", notify_on_way: true, notify_landed: true };
const p = (id: string, paid: string, land: string, usd: number, est: number, opts: Partial<NotifyPayout> = {}): NotifyPayout => ({
  id, paid_on: paid, usd_cents: usd, estimated_gbp_pence: est, actual_gbp_pence: null, expected_land_on: land,
  notified_way_at: null, notified_landed_at: null, ...opts,
});
const confirmedBefore = p("old", "2026-11-04", "2026-11-06", 18800, 13787, { actual_gbp_pence: 13815, notified_way_at: "x", notified_landed_at: "x" });

test("when labels", () => {
  assert.equal(whenLabel("2026-11-13", "2026-11-11"), "on Friday");
  assert.equal(whenLabel("2026-11-12", "2026-11-11"), "tomorrow");
  assert.equal(whenLabel("2026-11-20", "2026-11-11"), "on Fri 20 Nov");
});

test("on its way: the spec's wording, once the estimate exists", () => {
  const items = due(USER, [confirmedBefore, p("a", "2026-11-11", "2026-11-13", 32600, 24055)], "2026-11-11", 18);
  assert.deepEqual(items.map((i) => i.message), [
    { title: "Mercor paid $326", body: "About £240.55 lands in your bank on Friday.", tag: "way-2026-11-11", url: "/" },
  ]);
  assert.deepEqual(due(USER, [p("a", "2026-11-11", "2026-11-13", 32600, null as unknown as number, { estimated_gbp_pence: null })], "2026-11-11", 18), []);
});

test("should be in your bank: from 9:00 on the land day, not before, not if confirmed", () => {
  const way = p("a", "2026-11-11", "2026-11-13", 32600, 24055, { notified_way_at: "x" });
  assert.deepEqual(due(USER, [confirmedBefore, way], "2026-11-13", 8), []);
  assert.deepEqual(due(USER, [confirmedBefore, way], "2026-11-13", 9).map((i) => i.message.body), [
    "About £240.55 should be in your bank today, from your $326 Mercor payout.",
  ]);
  assert.deepEqual(due(USER, [confirmedBefore, { ...way, actual_gbp_pence: 24100 }], "2026-11-13", 9), []);
  assert.deepEqual(due(USER, [confirmedBefore, way], "2026-11-14", 9), []); // a missed day isn't sent late
});

test("first payout ever: asks to confirm", () => {
  const first = p("a", "2026-11-04", "2026-11-06", 18800, 13832, { notified_way_at: "x" });
  assert.deepEqual(due(USER, [first], "2026-11-06", 9).map((i) => i.message), [
    { title: "Your payout landed", body: "About £138.32 from your $188 Mercor payout. Tap to confirm.", tag: "landed-2026-11-04", url: "/" },
  ]);
});

test("old emails picked up later never notify", () => {
  assert.deepEqual(due(USER, [p("a", "2026-09-09", "2026-09-11", 57200, 41800)], "2026-11-09", 12), []);
  assert.deepEqual(due(USER, [p("a", "2026-11-11", "2026-11-13", 32600, 24055)], "2026-11-19", 12), []); // 8 days
});

test("an email read late still notifies once, saying the money is due today or already in", () => {
  // 18 Nov payouts read at 00:18 on their land day (the Gmail script had been stuck).
  const late = [confirmedBefore, p("a", "2026-11-18", "2026-11-20", 5200, 3912), p("b", "2026-11-18", "2026-11-20", 75700, 56957)];
  const items = due(USER, late, "2026-11-20", 0);
  assert.deepEqual(items.map((i) => [i.kind, i.alsoMark, i.message.title, i.message.body]), [
    ["way", "landed", "Mercor paid $809", "About £608.69 lands in your bank today."],
  ]);
  assert.deepEqual(due(USER, late, "2026-11-20", 10).length, 1); // after 9:00 still just the one
  assert.equal(due(USER, late, "2026-11-23", 10)[0].message.body, "About £608.69 should already be in your bank.");
});

test("a late email's one message isn't followed by 'should be in your bank'", async () => {
  const payouts = [confirmedBefore, p("a", "2026-11-18", "2026-11-20", 5200, 3912)];
  const { s, marked } = store(payouts);
  const send = async () => ({ ok: true, gone: false, status: 201 });
  assert.equal((await notifyAll(s, send, "2026-11-20", 0)).sent, 1);
  assert.equal((await notifyAll(s, send, "2026-11-20", 9)).sent, 0);
  assert.deepEqual(marked, [[["a"], "way"], [["a"], "landed"]]);
});

test("two payouts on one day: one notification with the total", () => {
  const items = due(USER, [confirmedBefore, p("a", "2026-11-11", "2026-11-13", 103800, 76400), p("b", "2026-11-11", "2026-11-13", 24600, 18100)], "2026-11-11", 18);
  assert.equal(items.length, 1);
  assert.equal(items[0].message.title, "Mercor paid $1,284");
  assert.equal(items[0].message.body, "About £945.00 lands in your bank on Friday.");
});

test("switches in Settings are respected", () => {
  const a = p("a", "2026-11-11", "2026-11-13", 32600, 24055);
  assert.deepEqual(due({ ...USER, notify_on_way: false }, [a], "2026-11-11", 18), []);
  assert.deepEqual(due({ ...USER, notify_landed: false }, [{ ...a, notified_way_at: "x" }], "2026-11-13", 10), []);
});

function store(payouts: NotifyPayout[], subs = [{ id: "s1", endpoint: "https://web.push.apple.com/a", p256dh: "k", auth: "a" }]) {
  const marked: [string[], Kind][] = [];
  const deleted: string[] = [];
  const s: NotifyStore = {
    async users() { return [USER]; },
    async payouts() { return payouts; },
    async subscriptions() { return subs.filter((x) => !deleted.includes(x.id)); },
    async deleteSubscription(id) { deleted.push(id); },
    async markNotified(ids, kind) { marked.push([ids, kind]); for (const id of ids) { const x = payouts.find((y) => y.id === id)!; if (kind === "way") x.notified_way_at = "now"; else x.notified_landed_at = "now"; } },
  };
  return { s, marked, deleted };
}

test("sends once, then never again", async () => {
  const payouts = [confirmedBefore, p("a", "2026-11-11", "2026-11-13", 32600, 24055)];
  const { s, marked } = store(payouts);
  const sent: string[] = [];
  const send = async (_: unknown, payload: string) => { sent.push(JSON.parse(payload).title); return { ok: true, gone: false, status: 201 }; };
  assert.equal((await notifyAll(s, send, "2026-11-11", 18)).sent, 1);
  assert.equal((await notifyAll(s, send, "2026-11-11", 19)).sent, 0);
  assert.deepEqual(sent, ["Mercor paid $326"]);
  assert.deepEqual(marked, [[["a"], "way"]]);
});

test("a dead subscription is removed and the deposit stays unmarked; no devices means wait", async () => {
  const payouts = [confirmedBefore, p("a", "2026-11-11", "2026-11-13", 32600, 24055)];
  const gone = store(payouts);
  const r = await notifyAll(gone.s, async () => ({ ok: false, gone: true, status: 410 }), "2026-11-11", 18);
  assert.deepEqual([r.sent, r.removedSubscriptions, gone.marked.length], [0, 1, 0]);

  const none = store(payouts, []);
  assert.equal((await notifyAll(none.s, async () => { throw new Error("must not send"); }, "2026-11-11", 18)).sent, 0);
  assert.equal(none.marked.length, 0);
});
