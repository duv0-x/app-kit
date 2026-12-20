/// <reference lib="webworker" />
// @app-kit/push/sw: a push-only service worker (no offline cache, no `fetch` handler).
//
// Only `import type` here: this module must not share runtime code with the client entry, or the
// bundler would split a common chunk and `sw.js` would carry an `import` (Safari registers it as
// a classic script). That is why the routes and `fromBase64Url` are copied, not imported.
import type { PushMessage } from "./types/PushMessage.js";
import type { PushSubscriptionInput } from "./types/PushSubscriptionInput.js";
import type { PushUnsubscribe } from "./types/PushUnsubscribe.js";
import type { VapidPublicKey } from "./types/VapidPublicKey.js";

declare const self: ServiceWorkerGlobalScope;

/** `kit-push` routes (same as `VAPID_KEY_PATH` and `SUBSCRIPTIONS_PATH` of the client). */
export const SW_VAPID_KEY_PATH = "/api/push/vapid-public-key";
export const SW_SUBSCRIPTIONS_PATH = "/api/push/subscriptions";

export interface PushServiceWorkerOptions {
  /**
   * The notification shown when the push has no payload or it does not parse, and the source of
   * each missing field. `fallback.url` is also where a tap goes when the URL is not same-origin.
   */
  fallback: PushMessage;
  /** Notification icon, e.g. `/icons/icon-192.png`. */
  icon?: string;
  /** Monochrome badge (Android). */
  badge?: string;
  /** Notification language. Default `es-CO`. */
  lang?: string;
}

/** The Worker's payload, field by field, with the fallback for what is missing or wrong. */
export function parsePushMessage(data: unknown, fallback: PushMessage): PushMessage {
  if (typeof data !== "object" || data === null) return fallback;
  const m = data as Partial<Record<keyof PushMessage, unknown>>;
  return {
    title: typeof m.title === "string" && m.title ? m.title : fallback.title,
    body: typeof m.body === "string" ? m.body : fallback.body,
    url: typeof m.url === "string" ? m.url : fallback.url,
    tag: typeof m.tag === "string" && m.tag ? m.tag : fallback.tag,
  };
}

/** Only this origin: a notification never opens another site. */
export function sameOriginUrl(url: string, origin: string, fallbackPath: string): string {
  try {
    const u = new URL(url, origin);
    if (u.origin === origin) return u.href;
  } catch {
    // falls through to the fallback
  }
  return new URL(fallbackPath, origin).href;
}

/** base64url → bytes (the VAPID key). */
export function swFromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Installs the handlers: `install`/`activate` (take control at once), `push` (one visible
 * notification per push), `notificationclick` (focus a window of the app and navigate, or open
 * one) and `pushsubscriptionchange` (subscribe again and tell the Worker).
 *
 * `sw` is only for tests; the app calls `installPushServiceWorker({ fallback: … })`.
 */
export function installPushServiceWorker(options: PushServiceWorkerOptions, sw: ServiceWorkerGlobalScope = self): void {
  const { fallback } = options;
  const origin = sw.location.origin;

  sw.addEventListener("install", () => {
    void sw.skipWaiting();
  });

  sw.addEventListener("activate", (event) => {
    event.waitUntil(sw.clients.claim());
  });

  sw.addEventListener("push", (event) => {
    let data: unknown = null;
    try {
      data = event.data ? event.data.json() : null;
    } catch {
      data = null;
    }
    const m = parsePushMessage(data, fallback);
    // iOS and Chrome require a visible notification for every push (userVisibleOnly).
    event.waitUntil(
      sw.registration.showNotification(m.title, {
        body: m.body,
        tag: m.tag,
        data: { url: m.url },
        icon: options.icon,
        badge: options.badge,
        lang: options.lang ?? "es-CO",
      }),
    );
  });

  sw.addEventListener("notificationclick", (event) => {
    event.notification.close();
    const data = event.notification.data as { url?: unknown } | null;
    const url = sameOriginUrl(typeof data?.url === "string" ? data.url : fallback.url, origin, fallback.url);
    event.waitUntil(
      (async () => {
        const windows = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
        const client = windows.find((c) => new URL(c.url).origin === origin);
        if (client) {
          const focused = await client.focus();
          // `navigate` only works on controlled clients; otherwise the page navigates on the message.
          const navigated = await focused.navigate(url).catch(() => null);
          if (!navigated) focused.postMessage({ type: "navigate", url });
          return;
        }
        await sw.clients.openWindow(url);
      })(),
    );
  });

  async function send(method: "POST" | "DELETE", body: PushSubscriptionInput | PushUnsubscribe): Promise<void> {
    const res = await fetch(SW_SUBSCRIPTIONS_PATH, {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw new Error(`${method} ${SW_SUBSCRIPTIONS_PATH}: HTTP ${res.status}`);
  }

  // The browser changed the subscription (Chrome, Firefox; Safari never fires it: there the app
  // re-syncs on open with `registerAndSync`). Subscribe again with the Worker's current key.
  sw.addEventListener("pushsubscriptionchange", (event) => {
    const e = event as ExtendableEvent & {
      oldSubscription?: PushSubscription | null;
      newSubscription?: PushSubscription | null;
    };
    e.waitUntil(
      (async () => {
        let sub = e.newSubscription ?? null;
        if (!sub) {
          const res = await fetch(SW_VAPID_KEY_PATH, { credentials: "same-origin" });
          if (!res.ok) throw new Error(`${SW_VAPID_KEY_PATH}: HTTP ${res.status}`);
          const { key } = (await res.json()) as VapidPublicKey;
          sub = await sw.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: swFromBase64Url(key) });
        }
        await send("POST", sub.toJSON() as PushSubscriptionInput);
        const old = e.oldSubscription?.endpoint;
        if (old && old !== sub.endpoint) await send("DELETE", { endpoint: old }).catch(() => undefined);
      })(),
    );
  });
}
