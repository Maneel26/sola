// Turning notifications on (step 6). On iPhone, Web Push only works in the app opened
// from the home screen (iOS 16.4+), and permission must be asked from a tap.
import { supabase } from "./data.ts";

export type PushState =
  | "unsupported" // this browser can't do Web Push
  | "needs_home_screen" // iPhone Safari tab: add Sola to the Home Screen first
  | "denied" // the person said no; only iOS Settings can undo it
  | "off" // can be turned on
  | "on";

const isIos = () => /iPhone|iPad|iPod/.test(navigator.userAgent);
const isStandalone = () =>
  matchMedia("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

export async function pushState(): Promise<PushState> {
  if (isIos() && !isStandalone()) return "needs_home_screen";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub ? "on" : "off";
}

function keyBytes(b64url: string): Uint8Array<ArrayBuffer> {
  const b = atob(b64url.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((b64url.length + 3) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

/** Ask permission, subscribe this device, save it, and send a hello notification. */
export async function turnOnPush(userId: string): Promise<void> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") throw new Error(permission === "denied" ? "denied" : "Notifications weren't allowed.");
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(import.meta.env.VITE_VAPID_PUBLIC_KEY) }));
  const json = sub.toJSON();
  const { error } = await supabase.from("push_subscriptions").upsert(
    { user_id: userId, endpoint: json.endpoint, p256dh: json.keys?.p256dh, auth: json.keys?.auth, user_agent: navigator.userAgent },
    { onConflict: "endpoint" },
  );
  if (error) throw new Error(`Couldn't save this device: ${error.message}`);
  const hello = await supabase.functions.invoke("push-hello");
  if (hello.error) throw new Error("Notifications are on, but the test notification didn't send.");
}
