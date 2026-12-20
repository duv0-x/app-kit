// An in-memory Cloudflare v4 API with the endpoints new-app uses, for the tests: it keeps state, so
// a second run sees what the first one created, and it counts every write.

export class FakeCloudflare {
  constructor({ accountId = "acc1", zones = ["example.com"], teamDomain = null, idps = [] } = {}) {
    this.accountId = accountId;
    this.zones = zones.map((name, i) => ({ id: `zone${i}`, name }));
    this.teamDomain = teamDomain;
    this.idps = idps;
    this.d1 = [];
    this.scripts = new Map(); // name → { secrets: Map }
    this.domains = [];
    this.apps = []; // { id, name, aud, ..., policies: [] }
    this.writes = []; // "METHOD path"
    this.seq = 0;
    this.fetch = this.fetch.bind(this);
  }

  id(prefix) {
    return `${prefix}-${++this.seq}`;
  }

  async fetch(url, { method = "GET", body } = {}) {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/client\/v4/, "");
    const q = u.searchParams;
    if (method !== "GET") this.writes.push(`${method} ${path}`);
    const json = typeof body === "string" ? JSON.parse(body) : null;
    const a = `/accounts/${this.accountId}`;
    let m;

    if (path === "/accounts" && method === "GET") return ok([{ id: this.accountId, name: "Test" }]);
    if (path === "/zones" && method === "GET") return ok(this.zones.filter((z) => z.name === q.get("name")));

    if (path === `${a}/d1/database`) {
      if (method === "GET") {
        // Like the real API: pages, and only total_count (no total_pages).
        const all = this.d1.filter((d) => !q.get("name") || d.name.includes(q.get("name")));
        const per = Number(q.get("per_page") ?? 100);
        const page = Number(q.get("page") ?? 1);
        return ok(all.slice((page - 1) * per, page * per), { total_count: all.length, page, per_page: per });
      }
      const db = { uuid: this.id("d1"), name: json.name };
      this.d1.push(db);
      return ok(db);
    }

    if ((m = new RegExp(`^${a}/workers/scripts/([^/]+)/settings$`).exec(path)) && method === "GET") {
      return this.scripts.has(m[1]) ? ok({}) : fail(404, 10007, "This Worker does not exist on your account.");
    }
    if ((m = new RegExp(`^${a}/workers/scripts/([^/]+)$`).exec(path)) && method === "PUT") {
      if (!(body instanceof FormData) || !body.get("metadata")) return fail(400, 10021, "metadata required");
      if (!this.scripts.has(m[1])) this.scripts.set(m[1], { secrets: new Map() });
      return ok({ id: m[1] });
    }
    if ((m = new RegExp(`^${a}/workers/scripts/([^/]+)/secrets$`).exec(path)) && method === "PUT") {
      const s = this.scripts.get(m[1]);
      if (!s) return fail(404, 10007, "This Worker does not exist on your account.");
      s.secrets.set(json.name, json.text);
      return ok({ name: json.name, type: json.type });
    }

    if (path === `${a}/workers/domains`) {
      if (method === "GET") {
        return ok(
          this.domains.filter(
            (d) => (!q.get("hostname") || d.hostname === q.get("hostname")) && (!q.get("service") || d.service === q.get("service")),
          ),
        );
      }
      if (!this.scripts.has(json.service)) return fail(400, 100114, "service not found");
      if (!this.zones.some((z) => z.id === json.zone_id)) return fail(400, 100117, "zone not found");
      this.domains = this.domains.filter((d) => d.hostname !== json.hostname);
      this.domains.push({ id: this.id("dom"), ...json });
      return ok(this.domains.at(-1));
    }

    if (path === `${a}/access/organizations` && method === "GET") {
      return this.teamDomain ? ok({ auth_domain: this.teamDomain }) : fail(403, 10000, "Authentication error");
    }
    if (path === `${a}/access/identity_providers` && method === "GET") return ok(this.idps);

    if (path === `${a}/access/apps`) {
      if (method === "GET") {
        const name = q.get("name");
        return ok(this.apps.filter((x) => !name || x.name.includes(name)).map(({ policies, ...x }) => x));
      }
      if (json.policies) return fail(400, 12130, "use the policies endpoint in this fake");
      const app = { ...json, id: this.id("app"), aud: this.id("aud"), policies: [] };
      this.apps.push(app);
      const { policies, ...out } = app;
      return ok(out);
    }
    if ((m = new RegExp(`^${a}/access/apps/([^/]+)$`).exec(path)) && method === "PUT") {
      const app = this.apps.find((x) => x.id === m[1]);
      if (!app) return fail(404, 12130, "app not found");
      if (json.policies) return fail(400, 12130, "use the policies endpoint in this fake");
      Object.assign(app, json); // like the API: a PUT without policies keeps them
      const { policies, ...out } = app;
      return ok(out);
    }
    if ((m = new RegExp(`^${a}/access/apps/([^/]+)/policies(?:/([^/]+))?$`).exec(path))) {
      const app = this.apps.find((x) => x.id === m[1]);
      if (!app) return fail(404, 12130, "app not found");
      if (method === "GET") return ok(app.policies);
      if (method === "POST") {
        app.policies.push({ ...json, id: this.id("pol") });
        return ok(app.policies.at(-1));
      }
      if (method === "PUT") {
        const i = app.policies.findIndex((p) => p.id === m[2]);
        if (i < 0) return fail(404, 12130, "policy not found");
        app.policies[i] = { ...json, id: m[2] };
        return ok(app.policies[i]);
      }
    }
    return fail(404, 7003, `fake: no route for ${method} ${path}`);
  }
}

function ok(result, info) {
  const list = Array.isArray(result);
  return new Response(
    JSON.stringify({
      success: true,
      errors: [],
      result,
      ...(list ? { result_info: info ?? { page: 1, per_page: 50, count: result.length, total_pages: 1 } } : {}),
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function fail(status, code, message) {
  return new Response(JSON.stringify({ success: false, errors: [{ code, message }], result: null }), {
    status,
    headers: { "content-type": "application/json" },
  });
}
