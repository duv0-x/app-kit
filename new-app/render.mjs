// Copies template/ into the app's directory: placeholders filled, app-kit dependencies pinned (or
// pointed at a local checkout) and nothing that already exists overwritten.

import { chmod, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";

/** Placeholders of template/ that new-app fills when it knows the value. */
export const PLACEHOLDERS = {
  name: "__APP_NAME__",
  domain: "__APP_DOMAIN__",
  accountId: "__CLOUDFLARE_ACCOUNT_ID__",
  databaseId: "__D1_DATABASE_ID__",
  teamDomain: "__ACCESS_TEAM_DOMAIN__",
  vapidPublicKey: "__VAPID_PUBLIC_KEY__",
};

const BINARY = /\.(png|ico|jpe?g|webp|gif|woff2?)$/i;
// Build output and installs, should a template/ ever have them locally.
const SKIP_DIRS = new Set(["node_modules", "target", "dist", "build", ".wrangler"]);

const GIT_DEP = /^(kit-[a-z0-9-]+) = \{ git = "https:\/\/github\.com\/duv0-x\/app-kit", tag = "[^"]+" \}$/gm;
const TARBALL_URL = /https:\/\/github\.com\/duv0-x\/app-kit\/releases\/download\/v[^/"]+\/app-kit-([a-z0-9-]+)-[^/"]+\.tgz/g;

/** Every file of `dir`, as paths relative to it (dotfiles included). */
export async function listFiles(dir) {
  const out = [];
  async function walk(d) {
    for (const e of await readdir(d, { withFileTypes: true })) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) await walk(join(d, e.name));
      } else if (e.isFile()) {
        out.push(relative(dir, join(d, e.name)));
      }
    }
  }
  await walk(dir);
  return out.sort();
}

/**
 * Where the app's kit dependencies point:
 * - `{ version }`: crates by `git + tag = "v<version>"`, packages by the Release tarball URL;
 * - `{ cratesDir, tarballs }`: crates by `path` (a local checkout's `crates/`) and packages by
 *   `file:` to the tarballs of `npm pack` (`tarballs` maps `ui` → absolute path).
 * `null` keeps what template/ says.
 */
export function rewriteKitDeps(text, kit) {
  if (!kit) return text;
  if (kit.version) {
    return text
      .replace(GIT_DEP, (_, crate) => `${crate} = { git = "https://github.com/duv0-x/app-kit", tag = "v${kit.version}" }`)
      .replace(
        TARBALL_URL,
        (_, pkg) => `https://github.com/duv0-x/app-kit/releases/download/v${kit.version}/app-kit-${pkg}-${kit.version}.tgz`,
      );
  }
  return text
    .replace(GIT_DEP, (_, crate) => `${crate} = { path = ${tomlString(join(kit.cratesDir, crate))} }`)
    .replace(TARBALL_URL, (_, pkg) => {
      const file = kit.tarballs[pkg];
      if (!file) throw new Error(`no tarball for @app-kit/${pkg} in --kit-tarballs`);
      return jsonInner(`file:${file}`);
    });
}

/** Replaces the placeholders whose value is known (`values` keys as in PLACEHOLDERS). */
export function fillPlaceholders(text, values) {
  let out = text;
  for (const [key, token] of Object.entries(PLACEHOLDERS)) {
    const v = values[key];
    if (v !== undefined && v !== null && v !== "") out = out.replaceAll(token, v);
  }
  return out;
}

/** The placeholders `text` still has. */
export function pendingPlaceholders(text) {
  return Object.entries(PLACEHOLDERS)
    .filter(([, token]) => text.includes(token))
    .map(([key]) => key);
}

/**
 * Copies `templateDir` into `dir`. A file that already exists is kept as is and reported: the app's
 * own README or docs/design.md, or a previous run's output.
 * `extra` adds files that do not live in template/ (`{ path: content }`).
 */
export async function renderTemplate({ templateDir, dir, values, kit, extra = {} }) {
  const written = [];
  const kept = [];
  const files = await listFiles(templateDir);
  const sources = new Map(files.map((f) => [f, () => readFile(join(templateDir, f))]));
  for (const [path, content] of Object.entries(extra)) sources.set(path, async () => Buffer.from(content));
  for (const [path, read] of [...sources].sort(([a], [b]) => a.localeCompare(b))) {
    const dest = join(dir, path);
    if (await exists(dest)) {
      kept.push(path);
      continue;
    }
    let content = await read();
    if (!BINARY.test(path)) content = rewriteKitDeps(fillPlaceholders(content.toString("utf8"), values), kit);
    await mkdir(dirname(dest), { recursive: true });
    await writeFile(dest, content);
    written.push(path);
  }
  return { written, kept };
}

/** Fills the known placeholders that an existing file still has (only those: nothing else changes). */
export async function fillFile(file, values) {
  if (!(await exists(file))) return [];
  const before = await readFile(file, "utf8");
  const after = fillPlaceholders(before, values);
  if (after !== before) await writeFile(file, after);
  return pendingPlaceholders(after);
}

/** `KEY=value` lines of a `.dev.vars` (dotenv): comments and blank lines skipped, quotes removed. */
export function parseDevVars(text) {
  const vars = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    vars[m[1]] = m[2].replace(/^(["'])(.*)\1$/, "$2");
  }
  return vars;
}

export async function readDevVars(file) {
  return (await exists(file)) ? parseDevVars(await readFile(file, "utf8")) : {};
}

/** Adds `KEY=value` to `.dev.vars` (created with mode 600: it holds secrets). */
export async function appendDevVar(file, key, value) {
  const before = (await exists(file)) ? await readFile(file, "utf8") : "";
  const sep = before === "" || before.endsWith("\n") ? "" : "\n";
  await writeFile(file, `${before}${sep}${key}=${value}\n`, { mode: 0o600 });
  await chmod(file, 0o600);
}

/**
 * Appends to an existing `.gitignore` the entries of `wanted` (the template's) that it lacks, so
 * `.dev.vars` (secrets) and builds stay out of git. Returns what it added.
 */
export async function ensureIgnored(file, wanted) {
  const current = (await exists(file)) ? await readFile(file, "utf8") : "";
  const have = new Set(current.split(/\r?\n/).map((l) => l.trim()));
  const missing = wanted
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#") && !have.has(l));
  if (missing.length === 0) return [];
  const sep = current === "" || current.endsWith("\n") ? "" : "\n";
  await writeFile(file, `${current}${sep}\n# app-kit (new-app)\n${missing.join("\n")}\n`);
  return missing;
}

/** `app-kit-<pkg>-<version>.tgz` files of a directory, by package (`ui`, `push`, `api`). */
export async function findTarballs(dir) {
  const out = {};
  for (const f of await readdir(dir)) {
    const m = /^app-kit-([a-z0-9-]+?)-\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?\.tgz$/.exec(f);
    if (!m) continue;
    if (out[m[1]]) throw new Error(`two tarballs for @app-kit/${m[1]} in ${dir}`);
    out[m[1]] = resolve(dir, f);
  }
  return out;
}

export async function exists(path) {
  try {
    await stat(path);
    return true;
  } catch (e) {
    if (e.code === "ENOENT") return false;
    throw e;
  }
}

function tomlString(s) {
  return `"${s.replaceAll("\\", "\\\\").replaceAll('"', '\\"')}"`;
}

/** `s` escaped for the inside of a JSON string (the template already has the quotes). */
function jsonInner(s) {
  return JSON.stringify(s).slice(1, -1);
}
