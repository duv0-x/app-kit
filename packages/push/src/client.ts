// Push on this device: service worker, permission and subscription. The Worker (`kit-push`)
// stores the subscriptions and sends the pushes; this only turns them on and keeps them alive.
import { isIos, isStandalone } from "./platform.js";
import type { PushSubscriptionInput } from "./types/PushSubscriptionInput.js";
import type { PushUnsubscribe } from "./types/PushUnsubscribe.js";
import type { VapidPublicKey } from "./types/VapidPublicKey.js";

/** `kit-push` routes. The service worker (`sw.ts`) keeps its own copy: it imports nothing at runtime. */
export const VAPID_KEY_PATH = "/api/push/vapid-public-key";
export const SUBSCRIPTIONS_PATH = "/api/push/subscriptions";

/**
 * Push state on this device:
 * - `unsupported`: the browser has no Push API;
 * - `install`: iPhone/iPad outside the installed app (iOS only gives push to the PWA, 16.4+);
 * - `blocked`: the permission was denied;
 * - `on`: there is a subscription;
 * - `off`: it can be turned on.
 */
export type PushState = "unsupported" | "install" | "blocked" | "on" | "off";

/**
 * How the client talks to the Worker. By default a plain same-origin `fetch`; an app behind
 * Access passes `{ get: apiFetch, send: apiSend }` from `@app-kit/api` to get its 401/403 handling.
 */
export interface PushApi {
  get<T>(path: string): Promise<T>;
  send(method: "POST" | "DELETE", path: string, body: unknown): Promise<unknown>;
}

export interface PushOptions {
  /** Service worker script. Default `/sw.js`. */
  swUrl?: string;
  /** Service worker scope. Default `/`. */
  scope?: string;
  /** `localStorage` key that remembers push was turned on in this device. Default `app-kit-push-enabled`. */
  storageKey?: string;
  api?: PushApi;
}

async function failure(res: Response, what: string): Promise<Error> {
  const body: unknown = await res.json().catch(() => undefined);
  const error = typeof body === "object" && body !== null ? (body as { error?: unknown }).error : undefined;
  return new Error(typeof error === "string" ? error : `${what}: HTTP ${res.status}`);
}

/** The default `PushApi`: same-origin `fetch`, `{error}` bodies as the error message. */
export const fetchApi: PushApi = {
  async get<T>(path: string): Promise<T> {
    const res = await fetch(path, { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!res.ok) throw await failure(res, `GET ${path}`);
    return (await res.json()) as T;
  },
  async send(method, path, body) {
    const res = await fetch(path, {
      method,
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (!res.ok) throw await failure(res, `${method} ${path}`);
    return undefined;
  },
};

function resolve(o: PushOptions = {}): Required<PushOptions> {
  return {
    swUrl: o.swUrl ?? "/sw.js",
    scope: o.scope ?? "/",
    storageKey: o.storageKey ?? "app-kit-push-enabled",
    api: o.api ?? fetchApi,
  };
}

function hasPushApi(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

/** `install` goes before `unsupported`: Safari on iOS outside the installed app has no PushManager. */
export function pushSupport(): "unsupported" | "install" | "ok" {
  if (isIos() && !isStandalone()) return "install";
  return hasPushApi() ? "ok" : "unsupported";
}

function register(o: Required<PushOptions>): Promise<ServiceWorkerRegistration> {
  return navigator.serviceWorker.register(o.swUrl, { scope: o.scope, updateViaCache: "none" });
}

export async function pushState(options?: PushOptions): Promise<PushState> {
  const o = resolve(options);
  const support = pushSupport();
  if (support !== "ok") return support;
  if (Notification.permission === "denied") return "blocked";
  const reg = await navigator.serviceWorker.getRegistration(o.scope);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  return sub && Notification.permission === "granted" ? "on" : "off";
}

/** base64url → bytes, for `applicationServerKey`. */
export function fromBase64Url(s: string): Uint8Array<ArrayBuffer> {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(s.length / 4) * 4, "=");
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function sameKey(sub: PushSubscription, key: Uint8Array): boolean {
  const current = sub.options.applicationServerKey;
  if (!current) return true; // the browser does not expose it: cannot compare
  const a = new Uint8Array(current);
  return a.length === key.length && a.every((b, i) => b === key[i]);
}

async function serverKey(o: Required<PushOptions>): Promise<Uint8Array<ArrayBuffer>> {
  const { key } = await o.api.get<VapidPublicKey>(VAPID_KEY_PATH);
  return fromBase64Url(key);
}

async function save(o: Required<PushOptions>, sub: PushSubscription): Promise<void> {
  const body = sub.toJSON() as PushSubscriptionInput;
  await o.api.send("POST", SUBSCRIPTIONS_PATH, body);
}

/** The current subscription, redone when the VAPID key rotated, or a new one. */
async function subscription(reg: ServiceWorkerRegistration, key: Uint8Array<ArrayBuffer>): Promise<PushSubscription> {
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  return sub ?? reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
}

/**
 * «Activar notificaciones». Call it **from the tap handler**: `requestPermission()` runs before
 * any `await` (iOS only grants the permission inside the user gesture). Returns the new state.
 */
export async function enablePush(options?: PushOptions): Promise<PushState> {
  const o = resolve(options);
  const permission = Notification.requestPermission();
  const reg = register(o);
  if ((await permission) !== "granted") {
    reg.catch(() => undefined); // not awaited: a failed registration must not be an unhandled rejection
    return Notification.permission === "denied" ? "blocked" : "off";
  }
  const r = await reg;
  await navigator.serviceWorker.ready;
  const sub = await subscription(r, await serverKey(o));
  try {
    await save(o, sub);
  } catch (e) {
    // Without the Worker's row nothing arrives: don't leave a subscription that says «on».
    await sub.unsubscribe().catch(() => undefined);
    throw e;
  }
  localStorage.setItem(o.storageKey, "1");
  return "on";
}

/** «Desactivar en este dispositivo»: deletes the Worker's row and the browser's subscription. */
export async function disablePush(options?: PushOptions): Promise<PushState> {
  const o = resolve(options);
  localStorage.removeItem(o.storageKey);
  const reg = await navigator.serviceWorker.getRegistration(o.scope);
  const sub = reg ? await reg.pushManager.getSubscription() : null;
  if (sub) {
    const body: PushUnsubscribe = { endpoint: sub.endpoint };
    await o.api.send("DELETE", SUBSCRIPTIONS_PATH, body);
    await sub.unsubscribe();
  }
  return pushState(o);
}

/**
 * On app start: registers the service worker and re-syncs the subscription.
 * - With a subscription: if the VAPID key changed (rotation) it is redone; then it is sent again
 *   (upsert) so the Worker has it even if it deleted it.
 * - Without one, with permission and turned on before in this device (Safari never fires
 *   `pushsubscriptionchange`): subscribes again.
 * Never asks for the permission. Errors are only logged: the settings screen shows the real state.
 */
export async function registerAndSync(options?: PushOptions): Promise<void> {
  if (pushSupport() !== "ok") return;
  const o = resolve(options);
  try {
    const reg = await register(o);
    if (Notification.permission !== "granted") return;
    const current = await reg.pushManager.getSubscription();
    if (!current && localStorage.getItem(o.storageKey) !== "1") return;
    await navigator.serviceWorker.ready;
    const sub = await subscription(reg, await serverKey(o));
    await save(o, sub);
    localStorage.setItem(o.storageKey, "1");
  } catch (e) {
    console.warn("app-kit: could not sync the push subscription", e);
  }
}

/**
 * The service worker asks the page to navigate (a notification tap on a window it does not
 * control). Calls `handler` with the same-origin URL; returns the function that stops listening.
 */
export function onNavigate(handler: (url: string) => void): () => void {
  if (!("serviceWorker" in navigator)) return () => undefined;
  const listener = (event: MessageEvent) => {
    const data = event.data as { type?: unknown; url?: unknown } | null;
    if (data?.type === "navigate" && typeof data.url === "string") handler(data.url);
  };
  navigator.serviceWorker.addEventListener("message", listener);
  return () => navigator.serviceWorker.removeEventListener("message", listener);
}
