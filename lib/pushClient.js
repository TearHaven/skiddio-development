// Browser side of notifications: permission, the service worker, and this device's
// push subscription (which lets reminders arrive while Skiddio is closed).

import { supabase } from "./supabase";

export const PUSH_MIGRATION = "supabase/migrations/20261211_add_push_reminders_and_note_links.sql";
const VAPID_PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
const SHOWN_CACHE = "skiddio-reminders-shown"; // filled by public/sw.js

// "on" once this person turns notifications on in this browser
function wantKey(userId) {
  return `skiddio-push:${userId}`;
}

export function pushConfigured() {
  return Boolean(VAPID_PUBLIC_KEY);
}

export function notificationSupport() {
  if (typeof window === "undefined") return { notifications: false, push: false };
  return {
    notifications: "Notification" in window,
    push: "serviceWorker" in navigator && "PushManager" in window,
  };
}

export function permissionState() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission; // "default" | "granted" | "denied"
}

export function notificationsWanted(userId) {
  try {
    return Boolean(userId) && localStorage.getItem(wantKey(userId)) === "on";
  } catch {
    return false;
  }
}

function setWanted(userId, on) {
  try {
    if (on) localStorage.setItem(wantKey(userId), "on");
    else localStorage.removeItem(wantKey(userId));
  } catch { /* ignore */ }
}

export function deviceTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function pushErrorMessage(error) {
  const message = error?.message || String(error);
  if (/(save_push_subscription|forget_push_subscription|push_subscriptions)/i.test(message)
    && /(schema cache|could not find|does not exist)/i.test(message)) {
    return `Push notifications aren't set up in Supabase yet. Run ${PUSH_MIGRATION} in the Supabase SQL Editor.`;
  }
  if (/push service not available|registration failed/i.test(message)) {
    return "This browser couldn't reach its push service. Notifications still work while Skiddio is open.";
  }
  return message;
}

export async function registerServiceWorker() {
  if (!notificationSupport().push) return null;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" });
  } catch {
    return null;
  }
}

function urlBase64ToUint8Array(base64String) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  return Uint8Array.from(raw, (character) => character.charCodeAt(0));
}

function sameKey(buffer, key) {
  if (!buffer) return false;
  const a = new Uint8Array(buffer);
  const b = urlBase64ToUint8Array(key);
  return a.length === b.length && a.every((value, index) => value === b[index]);
}

export async function currentSubscription() {
  if (!notificationSupport().push) return null;
  const registration = await navigator.serviceWorker.getRegistration("/");
  return registration ? registration.pushManager.getSubscription() : null;
}

// Is this browser's push address saved for the signed-in person? (Only then can
// reminders reach it while Skiddio is closed.)
export async function pushSaved() {
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return false;
  const { data, error } = await supabase
    .from("push_subscriptions")
    .select("endpoint")
    .eq("endpoint", subscription.endpoint)
    .maybeSingle();
  return !error && Boolean(data);
}

async function saveSubscription(subscription) {
  const json = subscription.toJSON();
  const { error } = await supabase.rpc("save_push_subscription", {
    p_endpoint: json.endpoint,
    p_p256dh: json.keys?.p256dh,
    p_auth: json.keys?.auth,
    p_time_zone: deviceTimeZone(),
    p_user_agent: navigator.userAgent,
  });
  if (error) throw new Error(pushErrorMessage(error));
}

// Subscribe this browser (or reuse its subscription) and save it for the signed-in person
async function ensureSubscription() {
  const registration = await registerServiceWorker();
  if (!registration) return false;
  await navigator.serviceWorker.ready;
  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameKey(subscription.options?.applicationServerKey, VAPID_PUBLIC_KEY)) {
    // Made with older keys: replace it
    await subscription.unsubscribe().catch(() => {});
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY),
    });
  }
  await saveSubscription(subscription);
  return true;
}

// Turn notifications on in this browser. Returns { permission, push }:
// push is true when reminders can also arrive while Skiddio is closed.
export async function enableNotifications(userId) {
  const support = notificationSupport();
  if (!support.notifications) throw new Error("This browser can't show notifications.");
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return { permission, push: false };
  setWanted(userId, true);
  await registerServiceWorker();
  if (!support.push || !pushConfigured()) return { permission, push: false };
  try {
    return { permission, push: await ensureSubscription() };
  } catch (error) {
    throw new Error(pushErrorMessage(error));
  }
}

export async function disableNotifications(userId) {
  setWanted(userId, false);
  const subscription = await currentSubscription().catch(() => null);
  if (!subscription) return;
  await supabase.rpc("forget_push_subscription", { p_endpoint: subscription.endpoint });
  await subscription.unsubscribe().catch(() => {});
}

// After sign-in: keep this browser's push address saved for whoever is signed in now,
// with today's time zone. Does nothing unless notifications were turned on here.
export async function resumeNotifications(userId) {
  await registerServiceWorker();
  if (!notificationsWanted(userId) || permissionState() !== "granted" || !pushConfigured() || !notificationSupport().push) return false;
  try {
    return await ensureSubscription();
  } catch {
    return false;
  }
}

// Before signing out: stop sending this person's reminders to this browser
export async function forgetThisDevice() {
  const subscription = await currentSubscription().catch(() => null);
  if (subscription) await supabase.rpc("forget_push_subscription", { p_endpoint: subscription.endpoint });
}

export async function sendTestPush(delaySeconds = 5) {
  const subscription = await currentSubscription();
  if (!subscription) throw new Error("Turn on notifications first.");
  const { data } = await supabase.auth.getSession();
  const response = await fetch("/api/push/test", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${data.session?.access_token || ""}`,
    },
    body: JSON.stringify({ subscription: subscription.toJSON(), delaySeconds }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || `The test failed (${response.status}).`);
  return result;
}

// Did the service worker already show this reminder as a notification (while Skiddio
// was closed)? Then the app shouldn't ding for it again when it opens.
export async function shownByPush(tag) {
  try {
    if (!tag || typeof caches === "undefined") return false;
    const cache = await caches.open(SHOWN_CACHE);
    return Boolean(await cache.match(`/__shown/${encodeURIComponent(tag)}`));
  } catch {
    return false;
  }
}

// A system notification from the open app. It uses the same tag as the server's push,
// so whichever arrives second replaces the first instead of showing twice.
export async function showDeviceNotification({ title, body, tag, url }) {
  if (permissionState() !== "granted") return false;
  try {
    const registration = await navigator.serviceWorker?.getRegistration("/");
    if (registration) {
      await registration.showNotification(title, { body, tag, renotify: false, data: { url } });
      return true;
    }
    const notification = new Notification(title, { body, tag });
    notification.onclick = () => { window.focus(); notification.close(); };
    return true;
  } catch {
    return false;
  }
}
