import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { ACCESS_RELOAD_KEY, ApiRequestError, apiFetch, apiSend } from "./index";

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

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

let fetchMock: ReturnType<typeof vi.fn>;
let reload: ReturnType<typeof vi.fn>;
let storage: MemoryStorage;

beforeEach(() => {
  fetchMock = vi.fn();
  reload = vi.fn();
  storage = new MemoryStorage();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("sessionStorage", storage);
  vi.stubGlobal("location", { reload });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Settles within a tick, or reports "pending". */
async function settle<T>(p: Promise<T>): Promise<{ value?: T; error?: unknown; pending?: true }> {
  return Promise.race([
    p.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    ),
    new Promise<{ pending: true }>((r) => setTimeout(() => r({ pending: true }), 20)),
  ]);
}

describe("apiFetch", () => {
  test("returns the JSON body, with Accept, same-origin credentials and manual redirects", async () => {
    fetchMock.mockResolvedValue(json(200, { email: "a@x" }));
    storage.setItem(ACCESS_RELOAD_KEY, "1");
    await expect(apiFetch<{ email: string }>("/api/me")).resolves.toEqual({ email: "a@x" });
    const [path, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(path).toBe("/api/me");
    expect(init.credentials).toBe("same-origin");
    expect(init.redirect).toBe("manual");
    expect(new Headers(init.headers).get("Accept")).toBe("application/json");
    // A good answer clears the reload guard.
    expect(storage.getItem(ACCESS_RELOAD_KEY)).toBeNull();
  });

  test("a 204 resolves to undefined", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiFetch<void>("/api/x")).resolves.toBeUndefined();
  });

  test("a Worker {error} becomes an ApiRequestError with its message, status and body", async () => {
    fetchMock.mockResolvedValue(json(409, { error: "ya existe", id: "7" }));
    const err = (await apiFetch("/api/x").catch((e: unknown) => e)) as ApiRequestError;
    expect(err).toBeInstanceOf(ApiRequestError);
    expect(err.status).toBe(409);
    expect(err.message).toBe("ya existe");
    expect(err.body).toEqual({ error: "ya existe", id: "7" });
  });

  test("an error without {error} falls back to the HTTP status", async () => {
    fetchMock.mockResolvedValue(new Response("boom", { status: 500 }));
    await expect(apiFetch("/api/x")).rejects.toMatchObject({ status: 500, message: "HTTP 500" });
  });

  test("a 200 that is not JSON is an error", async () => {
    fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }));
    await expect(apiFetch("/api/x")).rejects.toMatchObject({ status: 200, message: "Respuesta que no es JSON en /api/x" });
  });

  test("a network failure is status 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    await expect(apiFetch("/api/x")).rejects.toMatchObject({ status: 0, message: "Sin conexión con el servidor (Failed to fetch)" });
  });

  test("the Worker's own 403 {error} is a real error: no reload", async () => {
    fetchMock.mockResolvedValue(json(403, { error: "forbidden" }));
    await expect(apiFetch("/api/x")).rejects.toMatchObject({ status: 403, message: "forbidden" });
    expect(reload).not.toHaveBeenCalled();
  });

  test.each([
    ["an opaque redirect to the login", { type: "opaqueredirect", status: 0, ok: false }],
    ["a 401 without {error}", new Response("Unauthorized", { status: 401 })],
    ["a 403 without {error}", new Response("<html>Forbidden</html>", { status: 403 })],
  ])("%s reloads the page and never settles", async (_name, res) => {
    fetchMock.mockResolvedValue(res);
    expect(await settle(apiFetch("/api/x"))).toEqual({ pending: true });
    expect(reload).toHaveBeenCalledOnce();
    expect(storage.getItem(ACCESS_RELOAD_KEY)).not.toBeNull();
  });

  test("a second Access failure within a minute is an error, not another reload", async () => {
    storage.setItem(ACCESS_RELOAD_KEY, String(Date.now()));
    fetchMock.mockResolvedValue({ type: "opaqueredirect", status: 0, ok: false });
    const r = await settle(apiFetch("/api/x"));
    expect(r.error).toBeInstanceOf(ApiRequestError);
    expect(r.error).toMatchObject({ status: 401 });
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("apiSend", () => {
  test("sends a JSON body with its Content-Type", async () => {
    fetchMock.mockResolvedValue(json(201, { id: "1" }));
    await expect(apiSend("POST", "/api/items", { name: "a" })).resolves.toEqual({ id: "1" });
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"name":"a"}');
    const headers = new Headers(init.headers);
    expect(headers.get("Content-Type")).toBe("application/json");
    expect(headers.get("Accept")).toBe("application/json");
  });

  test("without a body, sends neither body nor Content-Type", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    await apiSend<void>("DELETE", "/api/items/1");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(init.body).toBeUndefined();
    expect(new Headers(init.headers).has("Content-Type")).toBe(false);
  });
});
