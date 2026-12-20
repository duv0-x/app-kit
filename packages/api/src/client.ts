import type { ApiError } from "./types/ApiError.js";

/** A failed API call: `status` is the HTTP status, or 0 when the server could not be reached. */
export class ApiRequestError extends Error {
  readonly status: number;
  /** The JSON error body, when there is one (a 409 with a domain body, for instance). */
  readonly body: unknown;
  constructor(status: number, message: string, body?: unknown) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.body = body;
  }
}

/** The Worker's error body, `{error: string}` (`kit-api`'s `ApiError`). */
function isApiError(body: unknown): body is ApiError {
  return typeof body === "object" && body !== null && typeof (body as { error?: unknown }).error === "string";
}

/** `sessionStorage` key with the time of the last reload for the Access login. */
export const ACCESS_RELOAD_KEY = "app-kit-access-reload";
const RELOAD_GUARD_MS = 60_000;

/**
 * The Access session expired: reload so Access asks for the login (that is not a load error).
 * At most once a minute, so a login that keeps failing shows as an error instead of reloading forever.
 */
function reloadForLogin(): boolean {
  const last = Number(sessionStorage.getItem(ACCESS_RELOAD_KEY) ?? 0);
  if (Date.now() - last < RELOAD_GUARD_MS) return false;
  sessionStorage.setItem(ACCESS_RELOAD_KEY, String(Date.now()));
  location.reload();
  return true;
}

/**
 * Typed fetch to the Worker API. `T` should be a ts-rs type generated from the Worker's DTOs.
 *
 * Without a session, Access answers a 302 to its login page (another origin), which a `fetch`
 * cannot follow: `redirect: "manual"` turns it into an `opaqueredirect` and the page reloads.
 * A 401/403 that is not the Worker's own `{error}` JSON is also Access. The Worker's 403s
 * (email not in the allowlist, missing config) are real errors: no reload.
 */
export async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (!headers.has("Accept")) headers.set("Accept", "application/json");

  let res: Response;
  try {
    res = await fetch(path, { ...init, headers, credentials: "same-origin", redirect: "manual" });
  } catch (e) {
    throw new ApiRequestError(0, `Sin conexión con el servidor (${e instanceof Error ? e.message : String(e)})`);
  }

  const body: unknown = res.type === "opaqueredirect" ? null : await res.json().catch(() => undefined);
  const fromAccess = res.type === "opaqueredirect" || ((res.status === 401 || res.status === 403) && !isApiError(body));
  if (fromAccess) {
    // While the page reloads, never settle: the screen keeps its loading state instead of flashing an error.
    if (reloadForLogin()) return new Promise<T>(() => {});
    throw new ApiRequestError(res.status || 401, "La sesión de Access no es válida. Recarga la página para iniciar sesión.");
  }
  if (!res.ok) {
    throw new ApiRequestError(res.status, isApiError(body) ? body.error : `HTTP ${res.status}`, body);
  }
  if (res.status === 204) {
    sessionStorage.removeItem(ACCESS_RELOAD_KEY);
    return undefined as T;
  }
  if (body === undefined) {
    throw new ApiRequestError(res.status, `Respuesta que no es JSON en ${path}`);
  }
  sessionStorage.removeItem(ACCESS_RELOAD_KEY);
  return body as T;
}

export type SendMethod = "POST" | "PUT" | "PATCH" | "DELETE";

/** POST/PUT/PATCH/DELETE with a JSON body. `T` is the response type (`void` for a 204). */
export function apiSend<T>(method: SendMethod, path: string, body?: unknown): Promise<T> {
  return apiFetch<T>(path, {
    method,
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}
