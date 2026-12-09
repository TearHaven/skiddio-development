// Skiddio service worker.
//
// Shows task reminders that arrive by push while Skiddio is closed or in the
// background, and opens the task when a notification is clicked. While a Skiddio tab
// is on screen, that tab shows the reminder itself (ding + pop-up) instead.

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

const SHOWN_CACHE = "skiddio-reminders-shown";

// Remember which reminders were shown, so an app opened later doesn't ding for them again
async function rememberShown(tag) {
  if (!tag) return;
  try {
    const cache = await caches.open(SHOWN_CACHE);
    await cache.put(`/__shown/${encodeURIComponent(tag)}`, new Response(String(Date.now())));
    const keys = await cache.keys();
    if (keys.length > 300) await Promise.all(keys.slice(0, keys.length - 200).map((key) => cache.delete(key)));
  } catch {
    // storage unavailable: at worst the app dings once more
  }
}

function isAppWindow(client) {
  try {
    return new URL(client.url).pathname.startsWith("/dashboard");
  } catch {
    return false;
  }
}

function appWindows() {
  return self.clients
    .matchAll({ type: "window", includeUncontrolled: true })
    .then((windows) => windows.filter(isAppWindow));
}

self.addEventListener("push", (event) => {
  let message = {};
  try {
    message = event.data ? event.data.json() : {};
  } catch {
    message = { body: event.data ? event.data.text() : "" };
  }
  const reminder = {
    ...message,
    title: message.title || "Skiddio",
    body: message.body || "",
    url: message.url || "/dashboard",
  };

  event.waitUntil(appWindows().then(async (apps) => {
    // Every open Skiddio tab hears about it, so it's marked as shown and dings only once
    for (const client of apps) client.postMessage({ type: "skiddio-reminder", reminder });
    if (apps.some((client) => client.visibilityState === "visible")) return;
    await self.registration.showNotification(reminder.title, {
      body: reminder.body,
      tag: reminder.tag,
      data: { url: reminder.url },
    });
    await rememberShown(reminder.tag);
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);

  event.waitUntil(appWindows().then(async (apps) => {
    const app = apps.find((client) => client.focused) || apps[0];
    if (app) {
      await app.focus();
      app.postMessage({ type: "skiddio-open", url: target.pathname + target.hash });
      return;
    }
    await self.clients.openWindow(target.href);
  }));
});
