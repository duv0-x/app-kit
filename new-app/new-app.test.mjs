// node --test new-app/: the generator without network, npm or cargo (fake Cloudflare and exec).

import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { FakeCloudflare } from "./fake-cloudflare.mjs";
import { emailRules } from "./cloudflare.mjs";
import { fillPlaceholders, parseDevVars, pendingPlaceholders, rewriteKitDeps } from "./render.mjs";
import { checkOptions, run, vapidPublicIn } from "./run.mjs";
import { generateVapid, publicKeyOf } from "./vapid.mjs";

const OPTS = { name: "demo", domain: "demo.example.com", emails: "B@x.co, a@x.co", skipInstall: true };

async function tmp() {
  return mkdtemp(join(tmpdir(), "new-app-test-"));
}

/** run() with a fake Cloudflare (if given), no git/npm/cargo and no output. */
function runIn(dir, { cf, env = {}, opts = {} } = {}) {
  const calls = [];
  return run(
    { ...OPTS, dir, ...opts },
    {
      env: cf ? { CLOUDFLARE_API_TOKEN: "t", ...env } : env,
      fetch: cf?.fetch ?? (() => Promise.reject(new Error("no network in tests"))),
      exec: async (cmd, args) => {
        calls.push([cmd, ...args].join(" "));
        if (cmd === "git" && args[0] === "rev-parse") throw new Error("not a repo");
      },
      log: () => {},
    },
  ).then((report) => ({ report, calls }));
}

test("checkOptions validates and normalizes", () => {
  const o = checkOptions({ name: "demo", domain: "Demo.Example", emails: "a@x,b@y, A@X" });
  assert.equal(o.domain, "demo.example");
  assert.deepEqual(o.emails, ["a@x", "b@y"]);
  assert.throws(() => checkOptions({ ...o, name: "Demo" }), /name/);
  assert.throws(() => checkOptions({ name: "demo", domain: "x", emails: "a@x" }), /--domain/);
  assert.throws(() => checkOptions({ name: "demo", domain: "a.bc", emails: "nope" }), /--emails/);
  assert.throws(() => checkOptions({ name: "demo", domain: "a.bc", emails: "a@x", kitPath: "/k" }), /together/);
  assert.throws(() => checkOptions({ name: "demo", domain: "a.bc", emails: "a@x", kitVersion: "1.0" }), /X\.Y\.Z/);
  for (const name of ["worker", "serde", "kit-api", "ts-rs", "kit-webpush"]) {
    assert.throws(() => checkOptions({ name, domain: "a.bc", emails: "a@x" }), /crate the Worker depends on/, name);
  }
});

test("VAPID: the public key is the pair of the private one", () => {
  const k = generateVapid();
  assert.equal(Buffer.from(k.privateKey, "base64url").length, 32);
  assert.equal(Buffer.from(k.publicKey, "base64url").length, 65);
  assert.equal(publicKeyOf(k.privateKey), k.publicKey);
  assert.throws(() => publicKeyOf("short"), /32-byte/);
});

test("rewriteKitDeps: version, or a local checkout", () => {
  const cargo = 'kit-api = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }\nworker = "0.9.0"\n';
  const pkg = '"@app-kit/ui": "https://github.com/duv0-x/app-kit/releases/download/v0.1.0/app-kit-ui-0.1.0.tgz",';
  assert.equal(rewriteKitDeps(cargo, null), cargo);
  assert.match(rewriteKitDeps(cargo, { version: "0.2.0-rc.1" }), /tag = "v0\.2\.0-rc\.1" \}/);
  assert.match(
    rewriteKitDeps(pkg, { version: "0.2.0" }),
    /download\/v0\.2\.0\/app-kit-ui-0\.2\.0\.tgz/,
  );
  const local = { cratesDir: "/kit/crates", tarballs: { ui: "/t/app-kit-ui-0.0.0.tgz" } };
  assert.equal(rewriteKitDeps(cargo, local), 'kit-api = { path = "/kit/crates/kit-api" }\nworker = "0.9.0"\n');
  assert.equal(rewriteKitDeps(pkg, local), '"@app-kit/ui": "file:/t/app-kit-ui-0.0.0.tgz",');
  assert.throws(() => rewriteKitDeps(pkg, { cratesDir: "/k", tarballs: {} }), /no tarball/);
});

test("placeholders and .dev.vars", () => {
  assert.equal(fillPlaceholders("__APP_NAME__ __D1_DATABASE_ID__", { name: "x", databaseId: null }), "x __D1_DATABASE_ID__");
  assert.deepEqual(pendingPlaceholders('"account_id": "__CLOUDFLARE_ACCOUNT_ID__"'), ["accountId"]);
  assert.deepEqual(parseDevVars('# c\nA=1\nB="two"\n\nbad line\n'), { A: "1", B: "two" });
  assert.equal(vapidPublicIn('"VAPID_PUBLIC_KEY": "__VAPID_PUBLIC_KEY__"'), null);
  assert.equal(vapidPublicIn('"VAPID_PUBLIC_KEY": "BAbc"'), "BAbc");
});

test("without credentials: the app is generated and Cloudflare is left as pending steps", async () => {
  const dir = await tmp();
  try {
    const { report, calls } = await runIn(dir);
    assert.ok(report.files.written.includes("worker/src/lib.rs"));
    assert.ok(report.files.written.includes("migrations/0001_push.sql"));
    assert.deepEqual(report.cloudflare, []);
    assert.equal(report.provisioned, false);
    assert.ok(report.pending.some((p) => p.includes("wrangler d1 create demo")));
    assert.deepEqual(calls, ["git rev-parse --show-toplevel", "git init -q -b master"]);

    const wrangler = await readFile(join(dir, "wrangler.jsonc"), "utf8");
    assert.match(wrangler, /"name": "demo"/);
    assert.match(wrangler, /"pattern": "demo\.example\.com"/);
    assert.match(wrangler, /__D1_DATABASE_ID__/);
    const dev = parseDevVars(await readFile(join(dir, ".dev.vars"), "utf8"));
    assert.equal(vapidPublicIn(wrangler), publicKeyOf(dev.VAPID_PRIVATE_KEY));
    assert.equal((await stat(join(dir, ".dev.vars"))).mode & 0o777, 0o600);
    const cargo = await readFile(join(dir, "worker/Cargo.toml"), "utf8");
    assert.match(cargo, /^name = "demo"$/m);
    for (const f of ["worker/src/lib.rs", "web/index.html", "CLAUDE.md", "web/src/sw.ts", "wrangler.jsonc"]) {
      assert.doesNotMatch(await readFile(join(dir, f), "utf8"), /__APP_(NAME|DOMAIN)__/, f);
    }
    // The icons are copied byte for byte.
    const png = await readFile(join(dir, "web/public/icons/icon-192.png"));
    assert.equal(png.subarray(1, 4).toString(), "PNG");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("files that exist are kept: the app's README and docs/design.md", async () => {
  const dir = await tmp();
  try {
    await mkdir(join(dir, "docs"), { recursive: true });
    await writeFile(join(dir, "README.md"), "mine\n");
    await writeFile(join(dir, "docs/design.md"), "design\n");
    const { report } = await runIn(dir);
    assert.deepEqual(report.files.kept, ["README.md"]);
    // An existing .gitignore is kept, but must still ignore .dev.vars (the VAPID private key).
    const dir2 = await tmp();
    await writeFile(join(dir2, ".gitignore"), "target\n");
    await runIn(dir2);
    const gi = await readFile(join(dir2, ".gitignore"), "utf8");
    assert.match(gi, /^target\n/);
    assert.match(gi, /^\.dev\.vars$/m);
    assert.match(gi, /^node_modules\/$/m);
    await rm(dir2, { recursive: true, force: true });
    assert.equal(await readFile(join(dir, "README.md"), "utf8"), "mine\n");
    assert.equal(await readFile(join(dir, "docs/design.md"), "utf8"), "design\n");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("with credentials: creates everything, and a second run duplicates nothing", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"], teamDomain: "team.cloudflareaccess.com", idps: [{ id: "otp1", type: "onetimepin" }] });
  try {
    const first = await runIn(dir, { cf });
    assert.equal(first.report.provisioned, true, first.report.warnings.join("; "));
    assert.deepEqual(
      first.report.cloudflare.map((c) => c.action),
      ["created", "created", "created", "created", "set", "set", "created"],
    );
    assert.equal(cf.d1.length, 1);
    assert.equal(cf.scripts.size, 1);
    assert.deepEqual(cf.domains.map((d) => [d.hostname, d.service, d.zone_id]), [["demo.example.com", "demo", "zone0"]]);
    const [login, pwa] = cf.apps;
    assert.equal(login.name, "demo");
    assert.equal(login.session_duration, "720h");
    assert.deepEqual(login.allowed_idps, ["otp1"]);
    assert.equal(login.auto_redirect_to_identity, true);
    assert.deepEqual(login.policies.map((p) => [p.name, p.decision, p.include]), [["Allow", "allow", emailRules(["a@x.co", "b@x.co"])]]);
    assert.equal(pwa.name, "demo-pwa");
    assert.deepEqual(pwa.destinations.map((d) => d.uri), ["demo.example.com/manifest.webmanifest", "demo.example.com/icons/*"]);
    assert.deepEqual(pwa.policies.map((p) => p.decision), ["bypass"]);
    const secrets = cf.scripts.get("demo").secrets;
    assert.equal(secrets.get("ACCESS_AUD"), login.aud);
    assert.equal(secrets.get("ALLOWED_EMAILS"), "b@x.co,a@x.co");
    const dev = parseDevVars(await readFile(join(dir, ".dev.vars"), "utf8"));
    assert.equal(secrets.get("VAPID_PRIVATE_KEY"), dev.VAPID_PRIVATE_KEY);

    const wrangler = await readFile(join(dir, "wrangler.jsonc"), "utf8");
    assert.deepEqual(pendingPlaceholders(wrangler), []);
    assert.match(wrangler, /"account_id": "acc1"/);
    assert.match(wrangler, new RegExp(`"database_id": "${cf.d1[0].uuid}"`));
    assert.match(wrangler, /"ACCESS_TEAM_DOMAIN": "team\.cloudflareaccess\.com"/);

    // The host is attached last, once Access protects it.
    const order = cf.writes.map((w) => w.replace(/\/accounts\/acc1/, ""));
    assert.ok(order.indexOf("PUT /workers/domains") > order.indexOf("POST /access/apps"));

    // Second run: nothing created, only the idempotent secret PUTs.
    const writesBefore = cf.writes.length;
    const second = await runIn(dir, { cf });
    assert.deepEqual(
      second.report.cloudflare.map((c) => c.action),
      ["exists", "exists", "exists", "exists", "set", "set", "exists"],
    );
    assert.deepEqual(
      cf.writes.slice(writesBefore).map((w) => w.replace(/\/accounts\/acc1/, "")),
      Array(3).fill("PUT /workers/scripts/demo/secrets"),
    );
    assert.equal(cf.d1.length, 1);
    assert.equal(cf.apps.length, 2);
    assert.equal(cf.domains.length, 1);
    assert.equal(cf.apps.reduce((n, a) => n + a.policies.length, 0), 2);
    assert.equal(await readFile(join(dir, "wrangler.jsonc"), "utf8"), wrangler);
    assert.equal(second.report.files.written.length, 0);
    assert.equal(secrets.get("VAPID_PRIVATE_KEY"), dev.VAPID_PRIVATE_KEY, "same VAPID key on a re-run");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("new emails update the Allow policy in place", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"] });
  try {
    await runIn(dir, { cf, opts: { teamDomain: "t.cloudflareaccess.com" } });
    const { report } = await runIn(dir, { cf, opts: { emails: "a@x.co,c@x.co" } });
    assert.equal(report.cloudflare.find((c) => c.what.startsWith("Access app demo ")).action, "updated");
    const login = cf.apps.find((a) => a.name === "demo");
    assert.equal(login.policies.length, 1);
    assert.deepEqual(login.policies[0].include, emailRules(["a@x.co", "c@x.co"]));
    assert.equal(cf.scripts.get("demo").secrets.get("ALLOWED_EMAILS"), "a@x.co,c@x.co");
    // Without an OTP provider the login allows every provider, and says so.
    assert.deepEqual(login.allowed_idps, []);
    assert.ok(report.warnings.some((w) => w.includes("--idp")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a first run without credentials, then one with them, fills wrangler.jsonc", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"], teamDomain: "team.cloudflareaccess.com" });
  try {
    await runIn(dir);
    const dev = await readFile(join(dir, ".dev.vars"), "utf8");
    const { report } = await runIn(dir, { cf, env: { CLOUDFLARE_ACCOUNT_ID: "acc1" } });
    assert.equal(report.provisioned, true);
    assert.deepEqual(pendingPlaceholders(await readFile(join(dir, "wrangler.jsonc"), "utf8")), []);
    assert.equal(await readFile(join(dir, ".dev.vars"), "utf8"), dev, "the VAPID pair is kept");
    assert.ok(!report.pending.some((p) => p.startsWith("Cloudflare")));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a custom domain of another Worker is not taken over", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"] });
  cf.scripts.set("other", { secrets: new Map() });
  cf.domains.push({ id: "d0", hostname: "demo.example.com", service: "other", zone_id: "zone0" });
  try {
    const { report } = await runIn(dir, { cf });
    assert.equal(report.provisioned, false);
    assert.ok(report.warnings.some((w) => w.includes('custom domain of the Worker "other"')));
    assert.equal(cf.domains[0].service, "other");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("an Access app with our name for another host is another app's: stop", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"] });
  cf.apps.push({ id: "x", name: "demo", aud: "other", domain: "demo.other.com", policies: [] });
  try {
    const { report } = await runIn(dir, { cf });
    assert.equal(report.provisioned, false);
    assert.ok(report.warnings.some((w) => w.includes("protects demo.other.com")));
    assert.equal(cf.scripts.get("demo")?.secrets.get("ACCESS_AUD"), undefined, "no foreign AUD as a secret");
    assert.deepEqual(cf.domains, [], "the host is not attached");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a Worker with our name that serves another host is another app's: stop before anything", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"] });
  cf.scripts.set("demo", { secrets: new Map() });
  cf.domains.push({ id: "d0", hostname: "old.example.com", service: "demo", zone_id: "zone0" });
  try {
    const { report } = await runIn(dir, { cf });
    assert.equal(report.provisioned, false);
    assert.ok(report.warnings.some((w) => w.includes("already serves old.example.com")));
    assert.deepEqual(cf.writes, []);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("a login created without the OTP provider is fixed when it is known", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"] });
  try {
    await runIn(dir, { cf });
    const { report } = await runIn(dir, { cf, opts: { idp: "otp9" } });
    const login = cf.apps.find((a) => a.name === "demo");
    assert.equal(report.cloudflare.find((c) => c.what.startsWith("Access app demo ")).action, "updated");
    assert.deepEqual(login.allowed_idps, ["otp9"]);
    assert.equal(login.auto_redirect_to_identity, true);
    assert.equal(login.policies.length, 1, "the PUT keeps the policy");
    assert.equal(cf.apps.length, 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("lists read every page, also with only total_count (D1)", async () => {
  const dir = await tmp();
  const cf = new FakeCloudflare({ zones: ["example.com"] });
  for (let i = 0; i < 120; i++) cf.d1.push({ uuid: `old-${i}`, name: `demo-${i}` });
  cf.d1.push({ uuid: "mine", name: "demo" });
  try {
    await runIn(dir, { cf });
    assert.equal(cf.d1.filter((d) => d.name === "demo").length, 1, "found on page 3, not created again");
    assert.match(await readFile(join(dir, "wrangler.jsonc"), "utf8"), /"database_id": "mine"/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
