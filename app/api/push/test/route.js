// Settings → Notifications → "Send a test": pushes one notification to this browser,
// after a few seconds so there's time to close or hide the tab.

import { bearerToken, pushKeysReady, sendPush, supabaseFor } from "@/lib/pushServer";

export const runtime = "nodejs";
export const maxDuration = 20;

export async function POST(request) {
  if (!pushKeysReady()) {
    return Response.json({ error: "Push keys are missing on the server (NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY)." }, { status: 500 });
  }

  const token = bearerToken(request);
  const supabase = supabaseFor(token);
  const { data: userData, error: userError } = token ? await supabase.auth.getUser(token) : { data: null, error: true };
  if (userError || !userData?.user) return Response.json({ error: "Sign in again, then retry." }, { status: 401 });

  const body = await request.json().catch(() => null);
  const endpoint = body?.subscription?.endpoint;
  if (typeof endpoint !== "string" || !endpoint.startsWith("https://")) {
    return Response.json({ error: "This browser didn't send its push address." }, { status: 400 });
  }

  // Only to a device this person saved (row-level security limits the query to their own)
  const { data: rows, error: rowsError } = await supabase
    .from("push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("endpoint", endpoint)
    .limit(1);
  if (rowsError) return Response.json({ error: rowsError.message }, { status: 500 });
  if (!rows?.length) {
    return Response.json({ error: "This browser isn't saved for notifications yet. Turn notifications off and on again." }, { status: 404 });
  }

  const delaySeconds = Math.min(Math.max(Number(body?.delaySeconds) || 0, 0), 8);
  if (delaySeconds) await new Promise((resolve) => setTimeout(resolve, delaySeconds * 1000));

  const [row] = rows;
  const result = await sendPush(
    { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
    {
      kind: "test",
      title: "Skiddio notifications are on",
      body: "Task reminders will show up like this, even when Skiddio is closed.",
      tag: `test:${Date.now()}`,
      url: "/dashboard",
    },
    { ttl: 60, origin: new URL(request.url).origin },
  );
  if (!result.ok) {
    const error = result.gone
      ? "This browser's push address has expired. Turn notifications off and on again."
      : `The push service refused the test (${result.status || "no answer"}).`;
    return Response.json({ error }, { status: 502 });
  }
  return Response.json({ ok: true });
}
