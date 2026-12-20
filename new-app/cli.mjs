#!/usr/bin/env node
// new-app <name> --domain <host> --emails <a,b> [options]: generates an app-kit app. See docs/guia.md.

import { parseArgs } from "node:util";
import { run } from "./run.mjs";

const USAGE = `Usage: new-app <name> --domain <host> --emails <a,b> [options]

Generates the app in ./<name> (or --dir) from app-kit's template/, without overwriting files that
already exist. With CLOUDFLARE_API_TOKEN set, also creates (or finds) its D1, Worker, custom domain,
Access apps and secrets; without it, prints those steps.

Options:
  --dir <path>           Where to generate it (default ./<name>)
  --kit-version <X.Y.Z>  app-kit version to pin (default: the one template/ pins)
  --kit-path <dir>       Use a local app-kit checkout: crates by path...
  --kit-tarballs <dir>   ...and packages from the tarballs of \`npm pack\` in <dir> (both together)
  --team-domain <host>   Access team domain (or ACCESS_TEAM_DOMAIN; else read from the API)
  --idp <id>             Access One-time PIN identity provider (or ACCESS_IDP_ID; else from the API)
  --no-cloudflare        Do not touch Cloudflare even if CLOUDFLARE_API_TOKEN is set
  --skip-install         Do not run npm install and cargo generate-lockfile
  -h, --help             This help

Environment: CLOUDFLARE_API_TOKEN, CLOUDFLARE_ACCOUNT_ID (optional if the token sees one account).`;

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      domain: { type: "string" },
      emails: { type: "string" },
      dir: { type: "string" },
      "kit-version": { type: "string" },
      "kit-path": { type: "string" },
      "kit-tarballs": { type: "string" },
      "team-domain": { type: "string" },
      idp: { type: "string" },
      "no-cloudflare": { type: "boolean" },
      "skip-install": { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
} catch (e) {
  console.error(`new-app: ${e.message}\n\n${USAGE}`);
  process.exit(2);
}

const { values: v, positionals } = args;
if (v.help) {
  console.log(USAGE);
  process.exit(0);
}
if (positionals.length !== 1) {
  console.error(`new-app: one name expected\n\n${USAGE}`);
  process.exit(2);
}

try {
  const report = await run({
    name: positionals[0],
    domain: v.domain,
    emails: v.emails,
    dir: v.dir,
    kitVersion: v["kit-version"],
    kitPath: v["kit-path"],
    kitTarballs: v["kit-tarballs"],
    teamDomain: v["team-domain"],
    idp: v.idp,
    cloudflare: !v["no-cloudflare"],
    skipInstall: v["skip-install"],
  });
  // A Cloudflare step that failed leaves a warning: the run is incomplete.
  process.exit(report.warnings.some((w) => w.startsWith("Cloudflare stopped")) ? 1 : 0);
} catch (e) {
  console.error(`new-app: ${e.message}`);
  process.exit(1);
}
