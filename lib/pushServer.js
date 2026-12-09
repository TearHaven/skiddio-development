// Server side of push notifications (used by the API routes only).

import webpush from "web-push";
import { createClient } from "@supabase/supabase-js";

const PUBLIC_KEY = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "";
const PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || "";

export function pushKeysReady() {
  return Boolean(PUBLIC_KEY && PRIVATE_KEY);
}

// Push services may contact this address about problems. It must be an https: or
// mailto: address, so local development uses a placeholder.
function vapidSubject(origin) {
  if (process.env.VAPID_SUBJECT) return process.env.VAPID_SUBJECT;
  if (origin && origin.startsWith("https://") && !/localhost/.test(origin)) return origin;
  return "mailto:skiddio@localhost";
}

// Supabase with the public key (and, when given, the signed-in person's token)
export function supabaseFor(accessToken) {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
    ...(accessToken ? { global: { headers: { Authorization: `Bearer ${accessToken}` } } } : {}),
  });
}

export function bearerToken(request) {
  const header = request.headers.get("authorization") || "";
  return header.startsWith("Bearer ") ? header.slice(7).trim() : "";
}

// Send one notification. A device that is gone for good (404/410) is forgotten.
export async function sendPush(subscription, payload, { ttl = 900, origin } = {}) {
  try {
    await webpush.sendNotification(subscription, JSON.stringify(payload), {
      TTL: ttl,
      urgency: "high",
      vapidDetails: { subject: vapidSubject(origin), publicKey: PUBLIC_KEY, privateKey: PRIVATE_KEY },
    });
    return { ok: true };
  } catch (error) {
    const status = error?.statusCode || 0;
    if (status === 404 || status === 410) {
      await supabaseFor().rpc("forget_push_subscription", { p_endpoint: subscription.endpoint });
      return { ok: false, gone: true, status };
    }
    const detail = error?.body || error?.message || "unknown error";
    console.error(`Push failed (${status || "no response"}): ${String(detail).slice(0, 200)}`);
    return { ok: false, status, error: detail };
  }
}
