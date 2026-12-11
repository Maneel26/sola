// The two notifications (spec "Notifications and edge cases"), decided per bank
// deposit (all of a day's payouts) and sent at most once each:
//   On its way:              when a payout email is read (paid in the last 7 days), even if
//                            it's read late: then it says the money lands today / is already in
//   Should be in your bank:  from 9:00 London time on the land date, if not confirmed yet
//                            (skipped when the payout email itself was only read that day)
// Old emails (paid over 7 days ago, e.g. the first import) never notify.

import type { PushResult, Subscription } from "./webpush.ts";

export type NotifyPayout = {
  id: string;
  paid_on: string;
  usd_cents: number;
  estimated_gbp_pence: number | null;
  actual_gbp_pence: number | null;
  expected_land_on: string | null;
  notified_way_at: string | null;
  notified_landed_at: string | null;
};
export type NotifyUser = { id: string; notify_on_way: boolean; notify_landed: boolean };
export type Message = { title: string; body: string; tag: string; url: string };
export type Kind = "way" | "landed";

export interface NotifyStore {
  users(): Promise<NotifyUser[]>;
  payouts(userId: string): Promise<NotifyPayout[]>;
  subscriptions(userId: string): Promise<(Subscription & { id: string })[]>;
  deleteSubscription(id: string): Promise<void>;
  markNotified(payoutIds: string[], kind: Kind, at: string): Promise<void>;
}

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const at = (d: string) => new Date(`${d}T12:00:00Z`);
const usd = (cents: number) => `$${(cents / 100).toLocaleString("en-US", { maximumFractionDigits: cents % 100 ? 2 : 0, minimumFractionDigits: cents % 100 ? 2 : 0 })}`;
const gbp = (pence: number) => `£${(pence / 100).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/** "on Friday" within the week, "on Fri 13 Nov" further out, "tomorrow" for tomorrow. */
export function whenLabel(land: string, today: string): string {
  const days = Math.round((at(land).getTime() - at(today).getTime()) / 864e5);
  if (days === 1) return "tomorrow";
  if (days < 7) return `on ${DAYS[at(land).getUTCDay()]}`;
  return `on ${DAYS[at(land).getUTCDay()].slice(0, 3)} ${Number(land.slice(8))} ${MONTHS[Number(land.slice(5, 7)) - 1]}`;
}

type Deposit = { paidOn: string; payouts: NotifyPayout[]; usdCents: number; pounds: number | null; landOn: string | null };

export function deposits(payouts: NotifyPayout[]): Deposit[] {
  const byDay = new Map<string, NotifyPayout[]>();
  for (const p of payouts) byDay.set(p.paid_on, [...(byDay.get(p.paid_on) ?? []), p]);
  return [...byDay].map(([paidOn, ps]) => ({
    paidOn,
    payouts: ps,
    usdCents: ps.reduce((s, p) => s + p.usd_cents, 0),
    pounds: ps.some((p) => p.estimated_gbp_pence == null) ? null : ps.reduce((s, p) => s + p.estimated_gbp_pence!, 0),
    landOn: ps.map((p) => p.expected_land_on).filter((d): d is string => d != null).sort().at(-1) ?? null,
  }));
}

const addDays = (d: string, n: number) => new Date(at(d).getTime() + n * 864e5).toISOString().slice(0, 10);

/** How far back a newly read payout email still notifies. */
export const RECENT_DAYS = 7;

export function wayMessage(d: Deposit, today: string): Message {
  const land = d.landOn!;
  const body = land > today
    ? `About ${gbp(d.pounds!)} lands in your bank ${whenLabel(land, today)}.`
    : land === today
      ? `About ${gbp(d.pounds!)} lands in your bank today.`
      : `About ${gbp(d.pounds!)} should already be in your bank.`;
  return {
    title: `Mercor paid ${usd(d.usdCents)}`,
    body,
    tag: `way-${d.paidOn}`,
    url: "/",
  };
}

export function landedMessage(d: Deposit, firstEver: boolean): Message {
  return firstEver
    ? { title: "Your payout landed", body: `About ${gbp(d.pounds!)} from your ${usd(d.usdCents)} Mercor payout. Tap to confirm.`, tag: `landed-${d.paidOn}`, url: "/" }
    : { title: "Should be in your bank today", body: `About ${gbp(d.pounds!)} should be in your bank today, from your ${usd(d.usdCents)} Mercor payout.`, tag: `landed-${d.paidOn}`, url: "/" };
}

/** What's due for one user now. */
export type Due = { kind: Kind; deposit: Deposit; message: Message; alsoMark?: Kind };

export function due(user: NotifyUser, payouts: NotifyPayout[], today: string, londonHour: number): Due[] {
  const firstEver = !payouts.some((p) => p.actual_gbp_pence != null);
  const out: Due[] = [];
  for (const d of deposits(payouts)) {
    if (d.pounds == null || d.landOn == null) continue; // not estimated yet: try again next run
    const confirmed = d.payouts.every((p) => p.actual_gbp_pence != null);
    if (user.notify_on_way && d.paidOn >= addDays(today, -RECENT_DAYS) && d.payouts.some((p) => p.notified_way_at == null)) {
      // Read on or after the land day: this one message covers "should be in your bank" too.
      out.push({ kind: "way", deposit: d, message: wayMessage(d, today), ...(d.landOn <= today ? { alsoMark: "landed" as Kind } : {}) });
      if (d.landOn <= today) continue;
    }
    if (user.notify_landed && !confirmed && d.landOn === today && londonHour >= 9 && d.payouts.some((p) => p.notified_landed_at == null)) {
      out.push({ kind: "landed", deposit: d, message: landedMessage(d, firstEver) });
    }
  }
  return out;
}

export type NotifySummary = { sent: number; failed: number; removedSubscriptions: number; messages: string[] };

/**
 * Send everything due to every user. A deposit is marked notified once at least one
 * of the user's devices accepted it; a user with no devices yet is left unmarked, so
 * a payout still on its way notifies after they turn notifications on.
 */
export async function notifyAll(
  store: NotifyStore,
  send: (sub: Subscription, payload: string) => Promise<PushResult>,
  today: string,
  londonHour: number,
  now = new Date(),
): Promise<NotifySummary> {
  const summary: NotifySummary = { sent: 0, failed: 0, removedSubscriptions: 0, messages: [] };
  for (const user of await store.users()) {
    const todo = due(user, await store.payouts(user.id), today, londonHour);
    if (todo.length === 0) continue;
    const subs = await store.subscriptions(user.id);
    if (subs.length === 0) continue;
    for (const item of todo) {
      let delivered = false;
      for (const sub of subs) {
        const r = await send(sub, JSON.stringify(item.message));
        if (r.ok) delivered = true;
        else if (r.gone) { await store.deleteSubscription(sub.id); summary.removedSubscriptions++; }
        else summary.failed++;
      }
      if (delivered) {
        await store.markNotified(item.deposit.payouts.map((p) => p.id), item.kind, now.toISOString());
        if (item.alsoMark) await store.markNotified(item.deposit.payouts.map((p) => p.id), item.alsoMark, now.toISOString());
        summary.sent++;
        summary.messages.push(`${item.message.title}: ${item.message.body}`);
      }
    }
  }
  return summary;
}
