import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import {
  SUBSCRIPTIONS_PATH,
  VAPID_KEY_PATH,
  disablePush,
  enablePush,
  fromBase64Url,
  onNavigate,
  pushState,
  pushSupport,
  registerAndSync,
  type PushApi,
} from "./index";
import { SW_SUBSCRIPTIONS_PATH, SW_VAPID_KEY_PATH, swFromBase64Url } from "./sw";

// A 65-byte uncompressed P-256 key, base64url without padding (as `kit-push` serves it).
const KEY_BYTES = Uint8Array.from({ length: 65 }, (_, i) => (i * 7 + 4) & 0xff);
const KEY = Buffer.from(KEY_BYTES).toString("base64url");
const OTHER_KEY = Uint8Array.from({ length: 65 }, () => 1);

class MemoryStorage {
  private m = new Map<string, string>();
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
}

interface FakeSub {
  endpoint: string;
  options: { applicationServerKey: ArrayBuffer | null };
  toJSON: () => unknown;
  unsubscribe: ReturnType<typeof vi.fn>;
}

function fakeSub(endpoint: string, key: Uint8Array | null): FakeSub {
  return {
    endpoint,
    options: { applicationServerKey: key ? (key.slice().buffer as ArrayBuffer) : null },
    toJSON: () => ({ endpoint, keys: { p256dh: "p", auth: "a" } }),
    unsubscribe: vi.fn().mockResolvedValue(true),
  };
}

let log: string[];
let permission: NotificationPermission;
let answer: NotificationPermission;
let current: FakeSub | null;
let registered: boolean;
let storage: MemoryStorage;
let api: { get: ReturnType<typeof vi.fn>; send: ReturnType<typeof vi.fn> };
let swListeners: Map<string, (e: unknown) => void>;
let userAgent: string;
let standalone: boolean;

const pushManager = {
  getSubscription: vi.fn(async () => current),
  subscribe: vi.fn(async (o: { applicationServerKey: Uint8Array }) => {
    log.push("subscribe");
    current = fakeSub("https://push.example/new", o.applicationServerKey);
    return current;
  }),
};
const registration = { pushManager };

beforeEach(() => {
  log = [];
  permission = "default";
  answer = "granted";
  current = null;
  registered = false;
  storage = new MemoryStorage();
  swListeners = new Map();
  userAgent = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140";
  standalone = false;
  pushManager.getSubscription.mockClear();
  pushManager.subscribe.mockClear();
  api = {
    get: vi.fn(async (path: string) => {
      log.push(`GET ${path}`);
      return { key: KEY };
    }),
    send: vi.fn(async (method: string, path: string) => {
      log.push(`${method} ${path}`);
    }),
  };

  const Notification = {
    get permission() {
      return permission;
    },
    requestPermission: vi.fn(() => {
      log.push("requestPermission");
      return Promise.resolve(answer).then((a) => {
        permission = a;
        return a;
      });
    }),
  };
  const serviceWorker = {
    register: vi.fn(() => {
      log.push("register");
      registered = true;
      return Promise.resolve(registration);
    }),
    getRegistration: vi.fn(async () => (registered ? registration : undefined)),
    ready: Promise.resolve(registration),
    addEventListener: vi.fn((type: string, l: (e: unknown) => void) => swListeners.set(type, l)),
    removeEventListener: vi.fn((type: string) => swListeners.delete(type)),
  };
  vi.stubGlobal("Notification", Notification);
  vi.stubGlobal("navigator", {
    get userAgent() {
      return userAgent;
    },
    maxTouchPoints: 0,
    get standalone() {
      return standalone;
    },
    serviceWorker,
  });
  vi.stubGlobal("window", {
    PushManager: function PushManager() {},
    Notification,
    matchMedia: () => ({ matches: false }),
  });
  vi.stubGlobal("localStorage", storage);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const opts = () => ({ api: api as unknown as PushApi });

describe("pushSupport", () => {
  test("ok with the Push API", () => {
    expect(pushSupport()).toBe("ok");
  });

  test("iPhone outside the installed app asks to install, even without PushManager", () => {
    userAgent = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)";
    vi.stubGlobal("window", { matchMedia: () => ({ matches: false }) });
    expect(pushSupport()).toBe("install");
    standalone = true;
    vi.stubGlobal("window", { PushManager: {}, Notification: {}, matchMedia: () => ({ matches: false }) });
    expect(pushSupport()).toBe("ok");
  });

  test("unsupported without PushManager", () => {
    vi.stubGlobal("window", { Notification: {}, matchMedia: () => ({ matches: false }) });
    expect(pushSupport()).toBe("unsupported");
  });
});

describe("enablePush", () => {
  test("asks for the permission before any await, then subscribes and saves", async () => {
    const p = enablePush(opts());
    // Synchronously, inside the tap: the permission request and the registration already ran.
    expect(log).toEqual(["requestPermission", "register"]);
    await expect(p).resolves.toBe("on");
    expect(log).toEqual(["requestPermission", "register", `GET ${VAPID_KEY_PATH}`, "subscribe", `POST ${SUBSCRIPTIONS_PATH}`]);
    expect(pushManager.subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: fromBase64Url(KEY) });
    expect(api.send).toHaveBeenCalledWith("POST", SUBSCRIPTIONS_PATH, { endpoint: "https://push.example/new", keys: { p256dh: "p", auth: "a" } });
    expect(storage.getItem("app-kit-push-enabled")).toBe("1");
  });

  test("denied → blocked; dismissed → off; nothing subscribed", async () => {
    answer = "denied";
    await expect(enablePush(opts())).resolves.toBe("blocked");
    answer = "default";
    permission = "default";
    await expect(enablePush(opts())).resolves.toBe("off");
    expect(pushManager.subscribe).not.toHaveBeenCalled();
  });

  test("a subscription with another VAPID key is redone", async () => {
    const old = fakeSub("https://push.example/old", OTHER_KEY);
    current = old;
    await enablePush(opts());
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(pushManager.subscribe).toHaveBeenCalled();
  });

  test("a subscription with the same key is kept", async () => {
    current = fakeSub("https://push.example/same", KEY_BYTES);
    await enablePush(opts());
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(api.send).toHaveBeenCalledWith("POST", SUBSCRIPTIONS_PATH, expect.objectContaining({ endpoint: "https://push.example/same" }));
  });

  test("if the Worker does not save it, the browser subscription is undone and the error rethrown", async () => {
    api.send.mockRejectedValue(new Error("db down"));
    await expect(enablePush(opts())).rejects.toThrow("db down");
    expect(current?.unsubscribe).toHaveBeenCalled();
    expect(storage.getItem("app-kit-push-enabled")).toBeNull();
  });

  test("custom swUrl, scope and storage key", async () => {
    await enablePush({ ...opts(), swUrl: "/push-sw.js", scope: "/app/", storageKey: "k" });
    expect(navigator.serviceWorker.register).toHaveBeenCalledWith("/push-sw.js", { scope: "/app/", updateViaCache: "none" });
    expect(storage.getItem("k")).toBe("1");
  });
});

describe("pushState and disablePush", () => {
  test("off, on, blocked", async () => {
    await expect(pushState(opts())).resolves.toBe("off");
    await enablePush(opts());
    await expect(pushState(opts())).resolves.toBe("on");
    permission = "denied";
    await expect(pushState(opts())).resolves.toBe("blocked");
  });

  test("disablePush deletes the Worker's row and the subscription", async () => {
    await enablePush(opts());
    const sub = current;
    current = sub;
    sub?.unsubscribe.mockImplementation(async () => {
      current = null;
      return true;
    });
    await expect(disablePush(opts())).resolves.toBe("off");
    expect(api.send).toHaveBeenLastCalledWith("DELETE", SUBSCRIPTIONS_PATH, { endpoint: "https://push.example/new" });
    expect(sub?.unsubscribe).toHaveBeenCalled();
    expect(storage.getItem("app-kit-push-enabled")).toBeNull();
  });
});

describe("registerAndSync", () => {
  test("registers the SW but does nothing else without permission, and never asks for it", async () => {
    await registerAndSync(opts());
    expect(log).toEqual(["register"]);
  });

  test("with permission but never turned on here: does not subscribe", async () => {
    permission = "granted";
    await registerAndSync(opts());
    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(api.send).not.toHaveBeenCalled();
  });

  test("turned on before and the subscription was lost (Safari): subscribes again", async () => {
    permission = "granted";
    storage.setItem("app-kit-push-enabled", "1");
    await registerAndSync(opts());
    expect(log).toEqual(["register", `GET ${VAPID_KEY_PATH}`, "subscribe", `POST ${SUBSCRIPTIONS_PATH}`]);
  });

  test("an existing subscription is sent again (upsert), and redone if the key rotated", async () => {
    permission = "granted";
    const old = fakeSub("https://push.example/old", OTHER_KEY);
    current = old;
    await registerAndSync(opts());
    expect(old.unsubscribe).toHaveBeenCalled();
    expect(api.send).toHaveBeenCalledWith("POST", SUBSCRIPTIONS_PATH, expect.objectContaining({ endpoint: "https://push.example/new" }));
    expect(storage.getItem("app-kit-push-enabled")).toBe("1");
  });

  test("errors are logged, not thrown", async () => {
    permission = "granted";
    storage.setItem("app-kit-push-enabled", "1");
    api.get.mockRejectedValue(new Error("offline"));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(registerAndSync(opts())).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalled();
  });
});

describe("default api (fetch)", () => {
  test("uses same-origin fetch and turns {error} into the message", async () => {
    const fetchMock = vi.fn(async (path: string, init?: RequestInit) => {
      if (path === VAPID_KEY_PATH) return new Response(JSON.stringify({ key: KEY }), { status: 200 });
      expect(init?.method).toBe("POST");
      return new Response(JSON.stringify({ error: "endpoint inválido" }), { status: 400 });
    });
    vi.stubGlobal("fetch", fetchMock);
    await expect(enablePush()).rejects.toThrow("endpoint inválido");
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({ credentials: "same-origin" });
  });
});

describe("onNavigate", () => {
  test("calls the handler for navigate messages only, until stopped", () => {
    const handler = vi.fn();
    const stop = onNavigate(handler);
    const listener = swListeners.get("message");
    listener?.({ data: { type: "navigate", url: "https://app.example/x" } });
    listener?.({ data: { type: "other", url: "/y" } });
    listener?.({ data: null });
    expect(handler).toHaveBeenCalledOnce();
    expect(handler).toHaveBeenCalledWith("https://app.example/x");
    stop();
    expect(swListeners.has("message")).toBe(false);
  });
});

describe("the service worker's copies", () => {
  test("same routes as the client", () => {
    expect(SW_VAPID_KEY_PATH).toBe(VAPID_KEY_PATH);
    expect(SW_SUBSCRIPTIONS_PATH).toBe(SUBSCRIPTIONS_PATH);
  });

  test("same base64url decoding, padded or not", () => {
    expect(Array.from(fromBase64Url(KEY))).toEqual(Array.from(KEY_BYTES));
    expect(Array.from(swFromBase64Url(KEY))).toEqual(Array.from(KEY_BYTES));
    expect(Array.from(fromBase64Url("-_8"))).toEqual([0xfb, 0xff]);
    expect(Array.from(swFromBase64Url("-_8="))).toEqual([0xfb, 0xff]);
  });
});
