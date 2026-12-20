import { apiFetch, apiSend } from "@app-kit/api";
import type { PushOptions } from "@app-kit/push";

/** With the @app-kit/api client, the push calls also handle the Access session (reload on 401/403). */
export const push: PushOptions = { api: { get: apiFetch, send: apiSend } };
