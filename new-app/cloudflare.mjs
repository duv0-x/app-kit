// Cloudflare resources of a new app, created idempotently through the v4 API: running new-app again
// finds what exists and only creates or fixes what is missing.

const API = "https://api.cloudflare.com/client/v4";

/** The placeholder script uploaded when the Worker does not exist yet: secrets and custom domains
 * need a script. The first `wrangler deploy` of the app's CI replaces it. */
export const PLACEHOLDER_SCRIPT = `export default {
  fetch() {
    return new Response("Not deployed yet.", { status: 503, headers: { "content-type": "text/plain" } });
  },
};
`;

/** Session of the app's Access login (spec of app-kit: 30 days). */
export const SESSION_DURATION = "720h";
export const ALLOW_POLICY = "Allow";
export const BYPASS_POLICY = "Bypass";

export class CloudflareError extends Error {
  constructor(method, path, status, errors) {
    const detail = (errors ?? []).map((e) => `${e.code}: ${e.message}`).join("; ") || `HTTP ${status}`;
    super(`${method} ${path}: ${detail}`);
    this.status = status;
    this.errors = errors ?? [];
  }
}

export class Cloudflare {
  /** `fetch` is injectable for the tests. */
  constructor({ token, accountId, fetch = globalThis.fetch }) {
    this.token = token;
    this.accountId = accountId;
    this.fetch = fetch;
  }

  async request(method, path, { json, form, query } = {}) {
    const url = new URL(API + path);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, String(v));
    const headers = { authorization: `Bearer ${this.token}` };
    let body;
    if (json !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(json);
    } else if (form) {
      body = form;
    }
    const res = await this.fetch(url, { method, headers, body });
    let data = null;
    try {
      data = await res.json();
    } catch {
      // A non-JSON body (rare) still fails below with its status.
    }
    if (!res.ok || !data?.success) throw new CloudflareError(method, path, res.status, data?.errors);
    return { result: data.result, info: data.result_info };
  }

  /** Every page of a list endpoint. */
  async list(path, query = {}) {
    const perPage = 50;
    const out = [];
    for (let page = 1; ; page++) {
      const { result, info } = await this.request("GET", path, { query: { ...query, page, per_page: perPage } });
      const items = result ?? [];
      out.push(...items);
      // Endpoints differ: some give total_pages, some only total_count (D1), some neither.
      const done =
        items.length === 0 ||
        (info?.total_pages !== undefined ? page >= info.total_pages
          : info?.total_count !== undefined ? out.length >= info.total_count
          : items.length < perPage);
      if (done) return out;
    }
  }

  acct(path) {
    return `/accounts/${this.accountId}${path}`;
  }
}

/** The token's account when CLOUDFLARE_ACCOUNT_ID is not set: only if it sees exactly one. */
export async function resolveAccountId(cf) {
  const accounts = await cf.list("/accounts");
  if (accounts.length !== 1) {
    throw new Error(`the token sees ${accounts.length} accounts: set CLOUDFLARE_ACCOUNT_ID`);
  }
  return accounts[0].id;
}

export async function ensureD1(cf, name) {
  const found = (await cf.list(cf.acct("/d1/database"), { name })).find((d) => d.name === name);
  if (found) return { action: "exists", id: found.uuid };
  const { result } = await cf.request("POST", cf.acct("/d1/database"), { json: { name } });
  return { action: "created", id: result.uuid };
}

/** The custom domains of a Worker. */
export async function workerDomains(cf, service) {
  return (await cf.list(cf.acct("/workers/domains"), { service })).filter((d) => d.service === service);
}

/**
 * Before touching anything: a Worker with this name that serves other hosts, and not this one, is
 * another app. Nothing is reused from it (its D1, its secrets, its Access apps).
 */
export async function checkWorkerOwner(cf, name, host) {
  const hosts = (await workerDomains(cf, name)).map((d) => d.hostname);
  if (hosts.length > 0 && !hosts.includes(host)) {
    throw new Error(
      `the Worker "${name}" already serves ${hosts.join(", ")}, not ${host}: another app (use another name) or a changed --domain`,
    );
  }
}

export async function ensureWorker(cf, name, compatibilityDate) {
  try {
    await cf.request("GET", cf.acct(`/workers/scripts/${name}/settings`));
    return { action: "exists" };
  } catch (e) {
    if (!(e instanceof CloudflareError) || e.status !== 404) throw e;
  }
  const form = new FormData();
  form.set("metadata", JSON.stringify({ main_module: "placeholder.mjs", compatibility_date: compatibilityDate }));
  form.set(
    "placeholder.mjs",
    new Blob([PLACEHOLDER_SCRIPT], { type: "application/javascript+module" }),
    "placeholder.mjs",
  );
  await cf.request("PUT", cf.acct(`/workers/scripts/${name}`), { form });
  return { action: "created" };
}

/** The zone of `host`: its longest suffix that is a zone of the account. */
export async function findZone(cf, host) {
  const labels = host.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const name = labels.slice(i).join(".");
    const zones = await cf.list("/zones", { name, "account.id": cf.accountId });
    const zone = zones.find((z) => z.name === name);
    if (zone) return zone;
  }
  throw new Error(`no zone of the account contains ${host}`);
}

export async function ensureCustomDomain(cf, host, service) {
  const current = (await cf.list(cf.acct("/workers/domains"), { hostname: host })).find((d) => d.hostname === host);
  if (current) {
    if (current.service !== service) {
      throw new Error(`${host} is already the custom domain of the Worker "${current.service}"`);
    }
    return { action: "exists" };
  }
  const zone = await findZone(cf, host);
  await cf.request("PUT", cf.acct("/workers/domains"), {
    json: { environment: "production", hostname: host, service, zone_id: zone.id },
  });
  return { action: "created" };
}

/** The team domain (`<team>.cloudflareaccess.com`), if the token can read the Access organization. */
export async function accessTeamDomain(cf) {
  try {
    const { result } = await cf.request("GET", cf.acct("/access/organizations"));
    return result?.auth_domain || null;
  } catch (e) {
    if (e instanceof CloudflareError) return null;
    throw e;
  }
}

/** The account's One-time PIN identity provider, if the token can list them. */
export async function otpIdp(cf) {
  try {
    const idps = await cf.list(cf.acct("/access/identity_providers"));
    return idps.find((i) => i.type === "onetimepin")?.id ?? null;
  } catch (e) {
    if (e instanceof CloudflareError) return null;
    throw e;
  }
}

/** The include rules of a policy for these emails, in a canonical order. */
export function emailRules(emails) {
  return [...emails].sort().map((email) => ({ email: { email } }));
}

function ruleEmails(include) {
  return (include ?? [])
    .map((r) => r.email?.email)
    .filter(Boolean)
    .map((e) => e.toLowerCase())
    .sort();
}

/** Fields of an existing app that new-app keeps as it wants them (a PUT without `policies` keeps them). */
const RECONCILED = ["session_duration", "allowed_idps", "auto_redirect_to_identity", "destinations"];

function sameValue(a, b) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * A self-hosted Access app with one app-scoped policy, found by its exact name. An app with that
 * name for another host is another app's: new-app stops. Otherwise its login settings are fixed if
 * they drifted (e.g. a first run without the OTP provider) and its policy created or fixed.
 */
async function ensureAccessApp(cf, app, policy, samePolicy) {
  const apps = await cf.list(cf.acct("/access/apps"), { name: app.name });
  let found = apps.find((a) => a.name === app.name);
  let action = "exists";
  if (found && found.domain !== app.domain) {
    throw new Error(
      `the Access app "${app.name}" protects ${found.domain}, not ${app.domain}: another app, or a changed --domain ` +
        "(delete or fix that Access app first)",
    );
  }
  if (!found) {
    ({ result: found } = await cf.request("POST", cf.acct("/access/apps"), { json: app }));
    action = "created";
  } else if (RECONCILED.some((k) => k in app && !sameValue(found[k], app[k]))) {
    ({ result: found } = await cf.request("PUT", cf.acct(`/access/apps/${found.id}`), { json: app }));
    action = "updated";
  }
  const policies = (await cf.list(cf.acct(`/access/apps/${found.id}/policies`))).filter((p) => p.name === policy.name);
  const [current, ...extra] = policies;
  if (!current) {
    await cf.request("POST", cf.acct(`/access/apps/${found.id}/policies`), { json: policy });
    if (action === "exists") action = "updated";
  } else if (!samePolicy(current)) {
    await cf.request("PUT", cf.acct(`/access/apps/${found.id}/policies/${current.id}`), { json: policy });
    action = "updated";
  }
  // Two policies with our name would be a duplicate: report it rather than guess which to delete.
  if (extra.length > 0) throw new Error(`Access app "${app.name}" has ${policies.length} policies named "${policy.name}"`);
  return { action, id: found.id, aud: found.aud };
}

/** The app's login: OTP (if its id is known), 30-day session, Allow for `emails`. */
export function ensureLoginApp(cf, { name, host, emails, idp }) {
  const app = {
    name,
    type: "self_hosted",
    domain: host,
    destinations: [{ type: "public", uri: host }],
    session_duration: SESSION_DURATION,
    app_launcher_visible: false,
    allowed_idps: idp ? [idp] : [],
    auto_redirect_to_identity: Boolean(idp),
  };
  const policy = { name: ALLOW_POLICY, decision: "allow", include: emailRules(emails), precedence: 1 };
  const want = emails.map((e) => e.toLowerCase()).sort();
  return ensureAccessApp(cf, app, policy, (p) => p.decision === "allow" && same(ruleEmails(p.include), want));
}

/** The PWA files the browser fetches without the Access cookie: Bypass for everyone. */
export function ensureBypassApp(cf, { name, host }) {
  const paths = [`${host}/manifest.webmanifest`, `${host}/icons/*`];
  const app = {
    name: `${name}-pwa`,
    type: "self_hosted",
    domain: paths[0],
    destinations: paths.map((uri) => ({ type: "public", uri })),
    session_duration: "24h",
    app_launcher_visible: false,
  };
  const policy = { name: BYPASS_POLICY, decision: "bypass", include: [{ everyone: {} }], precedence: 1 };
  return ensureAccessApp(
    cf,
    app,
    policy,
    (p) => p.decision === "bypass" && (p.include ?? []).length === 1 && "everyone" in p.include[0],
  );
}

/** Sets a Worker secret (PUT: the same value again is a no-op for the app). */
export async function putSecret(cf, script, name, text) {
  await cf.request("PUT", cf.acct(`/workers/scripts/${script}/secrets`), {
    json: { name, text, type: "secret_text" },
  });
}

function same(a, b) {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}
