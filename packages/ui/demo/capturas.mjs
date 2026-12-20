// Capturas de la demo de @app-kit/ui (docs/design.md regla 19): 390 × 844, Chrome headless con perfil
// temporal y CDP (`--window-size` no baja de ~500 px). Uso, con la demo servida:
//   npm run demo:build -w @app-kit/ui && npx vite preview packages/ui/demo --port 4317
//   node packages/ui/demo/capturas.mjs [http://localhost:4317]   (CHROME=<ruta> para otro binario)
// Escribe docs/design/capturas/<tema>-<pantalla>.png: inicio, ajustes, vacío, carga y error en los tres temas.
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? "http://localhost:4317";
const outDir = fileURLToPath(new URL("../../../docs/design/capturas/", import.meta.url));
mkdirSync(outDir, { recursive: true });
const chrome = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const port = 9400 + Math.floor(Math.random() * 400);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const temas = [
  ["evangelion", "tema=evangelion"],
  ["salvia-claro", "tema=salvia&modo=light"],
  ["durazno-oscuro", "tema=durazno&modo=dark"],
];
const pantallas = [
  ["inicio", "/"],
  ["ajustes", "/ajustes"],
  ["vacio", "/vacio"],
  ["carga", "/?estado=carga"],
  ["error", "/?estado=error"],
];

const profile = mkdtempSync(join(tmpdir(), "ak-capturas-"));
let proc;
let ws;
const waiting = new Map();
try {
  proc = spawn(chrome, [
    "--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--allow-file-access-from-files", "about:blank",
  ], { stdio: "ignore" });
  const spawnError = new Promise((_, rej) => proc.once("error", (e) => rej(new Error(`no se pudo abrir Chrome (${chrome}): ${e.message}`))));
  spawnError.catch(() => {});

  let target;
  for (let i = 0; i < 50 && !target; i++) {
    try {
      target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
    } catch {
      await Promise.race([sleep(200), spawnError]);
    }
  }
  if (!target) throw new Error("Chrome no abrió el puerto de depuración en 10 s");

  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener("open", res, { once: true });
    ws.addEventListener("error", () => rej(new Error("no se pudo conectar por CDP")), { once: true });
  });
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m); waiting.delete(m.id); }
  });
  ws.addEventListener("close", () => {
    for (const done of waiting.values()) done({ error: { message: "CDP cerrado" } });
    waiting.clear();
  });
  let seq = 0;
  const send = (method, params = {}) => new Promise((res, rej) => {
    const id = ++seq;
    const timer = setTimeout(() => { waiting.delete(id); rej(new Error(`${method}: sin respuesta en 30 s`)); }, 30000);
    waiting.set(id, (m) => { clearTimeout(timer); m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });

  await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  for (const [tema, q] of temas) {
    for (const [pantalla, path] of pantallas) {
      const url = new URL(path, base);
      for (const [k, v] of new URLSearchParams(q)) url.searchParams.set(k, v);
      await send("Page.navigate", { url: url.href });
      await sleep(300);
      await send("Runtime.evaluate", {
        expression: "new Promise((r) => document.readyState === 'complete' ? r() : addEventListener('load', () => r(), { once: true })).then(() => document.fonts.ready).then(() => true)",
        awaitPromise: true,
      });
      await sleep(400);
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      const out = join(outDir, `${tema}-${pantalla}.png`);
      writeFileSync(out, Buffer.from(data, "base64"));
      console.log(out);
    }
  }
} finally {
  try { ws?.close(); } catch {}
  if (proc && proc.exitCode === null && proc.signalCode === null && proc.pid) {
    const exited = new Promise((r) => proc.once("exit", r));
    proc.kill();
    await Promise.race([exited, sleep(5000)]);
  }
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
