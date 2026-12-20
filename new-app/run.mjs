// new-app: generates an app from template/ and, with Cloudflare credentials, creates its resources.
// Every step can run again: files that exist are kept and Cloudflare resources are found, not
// duplicated.

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, readFile, realpath } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  Cloudflare,
  SESSION_DURATION,
  accessTeamDomain,
  checkWorkerOwner,
  ensureBypassApp,
  ensureCustomDomain,
  ensureD1,
  ensureLoginApp,
  ensureWorker,
  otpIdp,
  putSecret,
  resolveAccountId,
} from "./cloudflare.mjs";
import {
  PLACEHOLDERS,
  appendDevVar,
  ensureIgnored,
  exists,
  fillFile,
  findTarballs,
  readDevVars,
  renderTemplate,
} from "./render.mjs";
import { generateVapid, publicKeyOf } from "./vapid.mjs";

export const KIT_DIR = fileURLToPath(new URL("..", import.meta.url));
export const COMPATIBILITY_DATE = "2026-12-01";

const NAME = /^[a-z][a-z0-9-]{0,52}[a-z0-9]$/;
const HOST = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
const EMAIL = /^[^\s@,]+@[^\s@,]+$/;
const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;

/** The worker crate's dependencies (crate names, with `_`): an app cannot be named like one. */
const RESERVED = new Set([
  ...(/^\[dependencies\]\n([\s\S]*?)^\[/m.exec(readFileSync(join(KIT_DIR, "template/worker/Cargo.toml"), "utf8"))?.[1] ?? "")
    .matchAll(/^([a-z0-9_-]+) = /gm)
    .map((m) => m[1].replaceAll("-", "_")),
  "kit_webpush",
]);

/** Validated options; throws with the message the user sees. */
export function checkOptions(o) {
  if (!o.name || !NAME.test(o.name)) {
    throw new Error("the name must be lowercase letters, digits and dashes (2–54), starting with a letter");
  }
  // The name is also the worker crate's: it cannot be one of its dependencies.
  if (RESERVED.has(o.name.replaceAll("-", "_"))) throw new Error(`"${o.name}" is a crate the Worker depends on: use another name`);
  const domain = (o.domain ?? "").toLowerCase();
  if (!HOST.test(domain)) throw new Error("--domain must be a hostname, like app.example.com");
  const emails = [...new Set((o.emails ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean))];
  if (emails.length === 0 || !emails.every((e) => EMAIL.test(e))) {
    throw new Error("--emails must be one or more emails separated by commas");
  }
  if (o.kitVersion && !VERSION.test(o.kitVersion)) throw new Error("--kit-version must be X.Y.Z");
  if (Boolean(o.kitPath) !== Boolean(o.kitTarballs)) {
    throw new Error("--kit-path and --kit-tarballs go together (a local checkout of app-kit)");
  }
  if (o.kitVersion && o.kitPath) throw new Error("--kit-version and --kit-path are exclusive");
  return { ...o, domain, emails, dir: resolve(o.dir ?? o.name) };
}

/**
 * Runs new-app. `env` gives CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID, ACCESS_TEAM_DOMAIN and
 * ACCESS_IDP_ID; `fetch` and `exec` are injectable for the tests. Returns the report it printed.
 */
export async function run(options, { env = process.env, fetch = globalThis.fetch, exec = execCmd, log = console.log } = {}) {
  const o = checkOptions(options);
  const report = { files: { written: [], kept: [] }, cloudflare: [], provisioned: false, pending: [], warnings: [] };
  const step = (what, result) => {
    report.cloudflare.push({ what, ...result });
    log(`  ${result.action.padEnd(8)} ${what}`);
  };

  // --- Kit dependencies
  let kit = null;
  if (o.kitVersion) kit = { version: o.kitVersion };
  if (o.kitPath) {
    const root = resolve(o.kitPath);
    kit = { cratesDir: join(root, "crates"), tarballs: await findTarballs(resolve(o.kitTarballs)) };
  }

  // --- VAPID: the private key lives in .dev.vars (git-ignored), its public key in wrangler.jsonc.
  await mkdir(o.dir, { recursive: true });
  const devVarsFile = join(o.dir, ".dev.vars");
  const wranglerFile = join(o.dir, "wrangler.jsonc");
  const devVars = await readDevVars(devVarsFile);
  const wranglerBefore = (await exists(wranglerFile)) ? await readFile(wranglerFile, "utf8") : null;
  const configuredPublic = wranglerBefore === null ? null : vapidPublicIn(wranglerBefore);
  let vapid = null; // { privateKey, publicKey } when this run knows the private key
  if (devVars.VAPID_PRIVATE_KEY) {
    vapid = { privateKey: devVars.VAPID_PRIVATE_KEY, publicKey: publicKeyOf(devVars.VAPID_PRIVATE_KEY) };
    if (configuredPublic && configuredPublic !== vapid.publicKey) {
      report.warnings.push(
        "VAPID_PUBLIC_KEY in wrangler.jsonc is not the pair of VAPID_PRIVATE_KEY in .dev.vars: left as is, fix one of them",
      );
      vapid = null;
    }
  } else if (configuredPublic) {
    report.warnings.push(
      "wrangler.jsonc has a VAPID key but .dev.vars has no VAPID_PRIVATE_KEY: the VAPID secret was not touched",
    );
  } else {
    vapid = generateVapid();
    await appendDevVar(devVarsFile, "VAPID_PRIVATE_KEY", vapid.privateKey);
  }

  // --- Files
  const values = {
    name: o.name,
    domain: o.domain,
    teamDomain: o.teamDomain ?? env.ACCESS_TEAM_DOMAIN,
    vapidPublicKey: vapid?.publicKey,
  };
  const migration = await readFile(join(KIT_DIR, "crates/kit-push/migrations/0001_push.sql"), "utf8");
  log(`new-app ${o.name} → ${o.dir}`);
  report.files = await renderTemplate({
    templateDir: join(KIT_DIR, "template"),
    dir: o.dir,
    values,
    kit,
    extra: { "migrations/0001_push.sql": migration },
  });
  log(`  ${report.files.written.length} files written, ${report.files.kept.length} kept (they already existed)`);
  for (const f of report.files.kept) log(`    kept ${f}`);
  // A .gitignore the directory already had must still keep secrets and builds out of git.
  const added = await ensureIgnored(join(o.dir, ".gitignore"), await readFile(join(KIT_DIR, "template/.gitignore"), "utf8"));
  if (added.length > 0) log(`    .gitignore: added ${added.join(" ")}`);

  // --- Cloudflare
  const token = o.cloudflare === false ? null : env.CLOUDFLARE_API_TOKEN;
  if (token) {
    log("Cloudflare:");
    try {
      await provision(o, { token, env, fetch, vapid, values, step, report });
    } catch (e) {
      report.warnings.push(`Cloudflare stopped: ${e.message}`);
    }
  }
  await fillFile(wranglerFile, values);
  pendingSteps(o, { vapid, report, wrangler: await readFile(wranglerFile, "utf8") });

  // --- git and dependencies
  if (!(await isRepoRoot(o.dir, exec))) {
    await exec("git", ["init", "-q", "-b", "master"], o.dir);
    log("  git init (branch master)");
  }
  if (!o.skipInstall) {
    log("Installing dependencies (npm install, cargo generate-lockfile)…");
    await exec("npm", ["install", "--no-audit", "--no-fund"], o.dir);
    await exec("cargo", ["generate-lockfile"], join(o.dir, "worker"));
  }

  // --- Summary
  for (const w of report.warnings) log(`warning: ${w}`);
  if (report.pending.length > 0) {
    log("\nPending:");
    report.pending.forEach((p, i) => log(`  ${i + 1}. ${p}`));
  }
  return report;
}

async function provision(o, { token, env, fetch, vapid, values, step, report }) {
  const cf = new Cloudflare({ token, accountId: env.CLOUDFLARE_ACCOUNT_ID, fetch });
  cf.accountId ??= await resolveAccountId(cf);
  values.accountId = cf.accountId;

  await checkWorkerOwner(cf, o.name, o.domain);
  const d1 = await ensureD1(cf, o.name);
  values.databaseId = d1.id;
  step(`D1 ${o.name}`, d1);

  step(`Worker ${o.name}`, await ensureWorker(cf, o.name, COMPATIBILITY_DATE));

  values.teamDomain ??= await accessTeamDomain(cf);
  const idp = o.idp ?? env.ACCESS_IDP_ID ?? (await otpIdp(cf));
  if (!idp) {
    report.warnings.push(
      "no One-time PIN identity provider found (pass --idp): the login allows every identity provider of the account",
    );
  }
  const login = await ensureLoginApp(cf, { name: o.name, host: o.domain, emails: o.emails, idp });
  step(`Access app ${o.name} (Allow: ${o.emails.length} emails)`, login);
  step(`Access app ${o.name}-pwa (Bypass)`, await ensureBypassApp(cf, { name: o.name, host: o.domain }));

  await putSecret(cf, o.name, "ACCESS_AUD", login.aud);
  await putSecret(cf, o.name, "ALLOWED_EMAILS", o.emails.join(","));
  step("secrets ACCESS_AUD, ALLOWED_EMAILS", { action: "set" });
  if (vapid) {
    await putSecret(cf, o.name, "VAPID_PRIVATE_KEY", vapid.privateKey);
    step("secret VAPID_PRIVATE_KEY", { action: "set" });
  }
  // Last: the host goes live only once Access protects it.
  step(`custom domain ${o.domain}`, await ensureCustomDomain(cf, o.domain, o.name));
  report.provisioned = true;
}

/** What is left for the user, after this run. */
function pendingSteps(o, { vapid, report, wrangler }) {
  const missing = Object.keys(PLACEHOLDERS).filter((k) => wrangler.includes(PLACEHOLDERS[k]));
  if (!report.provisioned) {
    report.pending.push(
      "Cloudflare: run new-app again with CLOUDFLARE_API_TOKEN (and CLOUDFLARE_ACCOUNT_ID) set: it creates the D1, " +
        "the Worker and its custom domain, the Access apps and the secrets, and fills wrangler.jsonc. Or by hand:",
    );
    if (missing.includes("accountId")) report.pending.push(`wrangler.jsonc: account_id (${PLACEHOLDERS.accountId})`);
    if (missing.includes("databaseId")) {
      report.pending.push(`npx wrangler d1 create ${o.name}, and its id in wrangler.jsonc (${PLACEHOLDERS.databaseId})`);
    }
    report.pending.push(
      `Access: app "${o.name}" for ${o.domain} (One-time PIN, session ${SESSION_DURATION}, Allow for the emails) and app ` +
        `"${o.name}-pwa" for ${o.domain}/manifest.webmanifest and ${o.domain}/icons/* (Bypass, everyone)`,
    );
    report.pending.push(
      "npx wrangler secret put ACCESS_AUD (the AUD of the Access app), ALLOWED_EMAILS (the emails, comma-separated)" +
        (vapid ? " and VAPID_PRIVATE_KEY (from .dev.vars)" : ""),
    );
  }
  if (missing.includes("teamDomain")) {
    report.pending.push(`wrangler.jsonc: ACCESS_TEAM_DOMAIN (<team>.cloudflareaccess.com; or pass --team-domain)`);
  }
  if (missing.includes("vapidPublicKey")) {
    report.pending.push("wrangler.jsonc: VAPID_PUBLIC_KEY (the pair of VAPID_PRIVATE_KEY)");
  }
  report.pending.push(
    "GitHub: push the repo and set its CLOUDFLARE_API_TOKEN secret (gh secret set CLOUDFLARE_API_TOKEN): " +
      "the CI deploys from master",
  );
}

/** The VAPID_PUBLIC_KEY of a wrangler.jsonc, unless it is still the placeholder. */
export function vapidPublicIn(wrangler) {
  const m = /"VAPID_PUBLIC_KEY"\s*:\s*"([^"]*)"/.exec(wrangler);
  return m && m[1] !== PLACEHOLDERS.vapidPublicKey && m[1] !== "" ? m[1] : null;
}

/** Whether `dir` is the root of a git repo: an app generated inside another repo (e.g. the clone of
 * app-kit) still gets its own. */
async function isRepoRoot(dir, exec) {
  if (await exists(join(dir, ".git"))) return true;
  try {
    const top = await exec("git", ["rev-parse", "--show-toplevel"], dir, { quiet: true, capture: true });
    return (await realpath(top.trim())) === (await realpath(dir));
  } catch {
    return false;
  }
}

/** Runs a command with inherited output (or its stdout returned, with `capture`); rejects on a non-zero exit. */
export function execCmd(cmd, args, cwd, { quiet = false, capture = false } = {}) {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, args, { cwd, stdio: capture ? ["ignore", "pipe", "ignore"] : quiet ? "ignore" : "inherit" });
    let out = "";
    p.stdout?.on("data", (d) => (out += d));
    p.on("error", fail);
    p.on("exit", (code) => (code === 0 ? ok(out) : fail(new Error(`${cmd} ${args.join(" ")} exited with ${code}`))));
  });
}

