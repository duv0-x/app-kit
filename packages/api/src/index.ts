/**
 * @app-kit/api: fetch client for the Worker API, with typed `{error}` responses and the
 * Cloudflare Access 401/403 handling. The React hook lives in `@app-kit/api/react`.
 */
export { ACCESS_RELOAD_KEY, ApiRequestError, apiFetch, apiSend } from "./client.js";
export type { SendMethod } from "./client.js";

// DTOs generated from the kit's crates by ts-rs (`cargo test`); never edited by hand.
export type { ApiError } from "./types/ApiError.js";
export type { Me } from "./types/Me.js";
