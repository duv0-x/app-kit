/**
 * @app-kit/push: the page side of Web Push (device state, `enablePush`, `disablePush`,
 * `registerAndSync`, `onNavigate`). The service worker lives in `@app-kit/push/sw`.
 */
export {
  SUBSCRIPTIONS_PATH,
  VAPID_KEY_PATH,
  disablePush,
  enablePush,
  fetchApi,
  fromBase64Url,
  onNavigate,
  pushState,
  pushSupport,
  registerAndSync,
} from "./client.js";
export type { PushApi, PushOptions, PushState } from "./client.js";
export { isIos, isStandalone } from "./platform.js";
// Copies of the ts-rs bindings ohmydog generates for these DTOs. They live outside `src/types/`
// (which CI regenerates from the kit's crates) until `kit-push` (app-kit#3) exports them there.
export type { PushKeys } from "./dto/PushKeys.js";
export type { PushMessage } from "./dto/PushMessage.js";
export type { PushSubscriptionInput } from "./dto/PushSubscriptionInput.js";
export type { PushUnsubscribe } from "./dto/PushUnsubscribe.js";
export type { VapidPublicKey } from "./dto/VapidPublicKey.js";
