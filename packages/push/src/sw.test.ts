import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { installPushServiceWorker, parsePushMessage, sameOriginUrl } from "./sw";
import type { PushMessage } from "./types/PushMessage.js";

const ORIGIN = "https://app.example";
const FALLBACK: PushMessage = { title: "app", body: "Toca para abrir.", url: "/inicio", tag: "app" };

describe("parsePushMessage", () => {
  test("keeps valid fields and fills the rest from the fallback", () => {
    expect(parsePushMessage({ title: "Hoy", body: "Pagar", url: "/mes", tag: "due:1" }, FALLBACK)).toEqual({
      title: "Hoy",
      body: "Pagar",
      url: "/mes",
      tag: "due:1",
    });
    expect(parsePushMessage({ title: "", body: 3, tag: "" }, FALLBACK)).toEqual(FALLBACK);
    expect(parsePushMessage({ title: "Solo título" }, FALLBACK)).toEqual({ ...FALLBACK, title: "Solo título" });
  });

  test("no payload or not an object → the fallback", () => {
    expect(parsePushMessage(null, FALLBACK)).toBe(FALLBACK);
    expect(parsePushMessage("hola", FALLBACK)).toBe(FALLBACK);
  });
});

describe("sameOriginUrl", () => {
  test("relative and same-origin URLs pass, others go to the fallback", () => {
    expect(sameOriginUrl("/mes?ym=2027-01", ORIGIN, "/inicio")).toBe(`${ORIGIN}/mes?ym=2027-01`);
    expect(sameOriginUrl(`${ORIGIN}/x`, ORIGIN, "/inicio")).toBe(`${ORIGIN}/x`);
    expect(sameOriginUrl("https://evil.example/x", ORIGIN, "/inicio")).toBe(`${ORIGIN}/inicio`);
    expect(sameOriginUrl("javascript:alert(1)", ORIGIN, "/inicio")).toBe(`${ORIGIN}/inicio`);
  });
});

type Handler = (event: unknown) => void;

function fakeScope() {
  const handlers = new Map<string, Handler>();
  const windows: Array<{ url: string; focus: ReturnType<typeof vi.fn> }> = [];
  const scope = {
    location: { origin: ORIGIN },
    addEventListener: (type: string, h: Handler) => handlers.set(type, h),
    skipWaiting: vi.fn(async () => undefined),
    clients: {
      claim: vi.fn(async () => undefined),
      matchAll: vi.fn(async () => windows),
      openWindow: vi.fn(async () => null),
    },
    registration: {
      showNotification: vi.fn(async () => undefined),
      pushManager: {
        subscribe: vi.fn(async () => ({ endpoint: "https://push.example/new", toJSON: () => ({ endpoint: "https://push.example/new", keys: { p256dh: "p", auth: "a" } }) })),
      },
    },
  };
  return { scope, handlers, windows };
}

/** Dispatches `type` with `extra` and resolves what was passed to `waitUntil`. */
async function dispatch(handlers: Map<string, Handler>, type: string, extra: object): Promise<void> {
  let waited: Promise<unknown> = Promise.resolve();
  handlers.get(type)?.({ ...extra, waitUntil: (p: Promise<unknown>) => (waited = p) });
  await waited;
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn(async (path: string) =>
    path === "/api/push/vapid-public-key" ? new Response(JSON.stringify({ key: "AQID" }), { status: 200 }) : new Response(null, { status: 204 }),
  );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

function install() {
  const f = fakeScope();
  installPushServiceWorker({ fallback: FALLBACK, icon: "/icons/icon-192.png" }, f.scope as unknown as ServiceWorkerGlobalScope);
  return f;
}

describe("installPushServiceWorker", () => {
  test("push shows one notification from the payload", async () => {
    const { scope, handlers } = install();
    await dispatch(handlers, "push", { data: { json: () => ({ title: "Vence hoy", body: "Arriendo", url: "/mes", tag: "due_end:1" }) } });
    expect(scope.registration.showNotification).toHaveBeenCalledWith("Vence hoy", {
      body: "Arriendo",
      tag: "due_end:1",
      data: { url: "/mes" },
      icon: "/icons/icon-192.png",
      badge: undefined,
      lang: "es-CO",
    });
  });

  test("push without payload, or one that does not parse, shows the fallback", async () => {
    const { scope, handlers } = install();
    await dispatch(handlers, "push", { data: null });
    await dispatch(handlers, "push", { data: { json: () => { throw new SyntaxError("bad"); } } });
    expect(scope.registration.showNotification).toHaveBeenCalledTimes(2);
    for (const call of scope.registration.showNotification.mock.calls as unknown as Array<[string, { body: string }]>) {
      expect(call[0]).toBe(FALLBACK.title);
      expect(call[1].body).toBe(FALLBACK.body);
    }
  });

  test("notificationclick focuses an open window and navigates", async () => {
    const { scope, handlers, windows } = install();
    const navigate = vi.fn(async () => ({}));
    const focused = { navigate, postMessage: vi.fn() };
    windows.push({ url: `${ORIGIN}/otra`, focus: vi.fn(async () => focused) });
    const close = vi.fn();
    await dispatch(handlers, "notificationclick", { notification: { close, data: { url: "/mes" } } });
    expect(close).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(`${ORIGIN}/mes`);
    expect(focused.postMessage).not.toHaveBeenCalled();
    expect(scope.clients.openWindow).not.toHaveBeenCalled();
  });

  test("an uncontrolled window gets a navigate message instead", async () => {
    const { handlers, windows } = install();
    const focused = { navigate: vi.fn(async () => Promise.reject(new TypeError("not controlled"))), postMessage: vi.fn() };
    windows.push({ url: `${ORIGIN}/`, focus: vi.fn(async () => focused) });
    await dispatch(handlers, "notificationclick", { notification: { close: vi.fn(), data: { url: "/mes" } } });
    expect(focused.postMessage).toHaveBeenCalledWith({ type: "navigate", url: `${ORIGIN}/mes` });
  });

  test("without a window, opens one; a foreign URL opens the fallback", async () => {
    const { scope, handlers } = install();
    await dispatch(handlers, "notificationclick", { notification: { close: vi.fn(), data: { url: "https://evil.example/" } } });
    expect(scope.clients.openWindow).toHaveBeenCalledWith(`${ORIGIN}/inicio`);
  });

  test("pushsubscriptionchange with a new subscription saves it and deletes the old one", async () => {
    const { handlers, scope } = install();
    await dispatch(handlers, "pushsubscriptionchange", {
      oldSubscription: { endpoint: "https://push.example/old" },
      newSubscription: { endpoint: "https://push.example/new", toJSON: () => ({ endpoint: "https://push.example/new", keys: { p256dh: "p", auth: "a" } }) },
    });
    expect(scope.registration.pushManager.subscribe).not.toHaveBeenCalled();
    const calls = fetchMock.mock.calls as Array<[string, RequestInit]>;
    expect(calls.map(([p, i]) => `${i.method} ${p}`)).toEqual(["POST /api/push/subscriptions", "DELETE /api/push/subscriptions"]);
    expect(JSON.parse(String(calls[1]?.[1].body))).toEqual({ endpoint: "https://push.example/old" });
  });

  test("pushsubscriptionchange without one subscribes again with the Worker's key", async () => {
    const { handlers, scope } = install();
    await dispatch(handlers, "pushsubscriptionchange", { oldSubscription: null, newSubscription: null });
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/push/vapid-public-key");
    expect(scope.registration.pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([1, 2, 3]) });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  test("install takes over at once", async () => {
    const { scope, handlers } = install();
    handlers.get("install")?.({});
    await dispatch(handlers, "activate", {});
    expect(scope.skipWaiting).toHaveBeenCalled();
    expect(scope.clients.claim).toHaveBeenCalled();
  });
});
