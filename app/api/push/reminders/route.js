// Called once a minute by Supabase (pg_cron + pg_net) with the reminders that are due.
// Sends each one to every device its owner turned notifications on for.

import { timingSafeEqual } from "node:crypto";
import { reminderMessage } from "@/lib/reminders";
import { pushKeysReady, sendPush } from "@/lib/pushServer";

export const runtime = "nodejs";
export const maxDuration = 30;

function fromSupabase(request) {
  const secret = process.env.CRON_SECRET || "";
  const given = Buffer.from(request.headers.get("authorization") || "");
  const expected = Buffer.from(`Bearer ${secret}`);
  return Boolean(secret) && given.length === expected.length && timingSafeEqual(given, expected);
}

export async function POST(request) {
  if (!fromSupabase(request)) return Response.json({ error: "Not allowed." }, { status: 401 });
  if (!pushKeysReady()) return Response.json({ error: "Push keys are missing on the server." }, { status: 500 });

  const body = await request.json().catch(() => null);
  const batch = Array.isArray(body?.batch) ? body.batch : [];
  const origin = new URL(request.url).origin;
  const now = new Date();
  const sends = [];

  for (const entry of batch) {
    const subscriptions = Array.isArray(entry?.subscriptions) ? entry.subscriptions : [];
    for (const item of Array.isArray(entry?.reminders) ? entry.reminders : []) {
      const message = reminderMessage(
        { kind: item.kind, taskId: item.task_id, title: item.title, startAt: item.start_at, endAt: item.end_at },
        now,
        item.time_zone,
      );
      const payload = { ...message, kind: item.kind, taskId: item.task_id, userId: entry.user_id };
      // A "starting soon" reminder is useless once the task has started
      const ttl = item.kind === "soon" ? 15 * 60 : 60 * 60;
      for (const subscription of subscriptions) sends.push(sendPush(subscription, payload, { ttl, origin }));
    }
  }

  const results = await Promise.all(sends);
  return Response.json({
    sent: results.filter((result) => result.ok).length,
    removed: results.filter((result) => result.gone).length,
    failed: results.filter((result) => !result.ok && !result.gone).length,
  });
}
