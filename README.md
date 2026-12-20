# app-kit

Stack base, módulos reutilizables (Rust + npm) y generador de web apps sobre Cloudflare Workers.

| Módulo | Qué hace |
|---|---|
| `kit-access` | Verifica el JWT de Cloudflare Access y la allowlist de emails |
| `kit-api` | `AppError` → JSON `{error}`, `Patch<T>`, ids, reloj UTC ⇄ `America/Bogota` |
| `kit-webpush` | Cifrado Web Push (RFC 8291) y JWT VAPID (RFC 8292) con RustCrypto, compatible con wasm32 |
| `kit-push` | Suscripciones, reclamo en `push_log`, envío y limpieza ante 404/410 |
| `@app-kit/ui` | Tokens, temas (Salvia, Durazno, Evangelion) y shell PWA |
| `@app-kit/push` | Service worker de push y activación desde el cliente |
| `@app-kit/api` | Cliente `fetch` con errores `{error}` tipados |

## Crear una app

```bash
bin/new-app <nombre> --domain <host> --emails <a,b>
```

Genera el repo de la app desde [`template/`](template/) (Worker Rust + D1 + Access, web React + PWA, temas, push y CI con deploy) sin pisar lo que ya exista y, con `CLOUDFLARE_API_TOKEN`, crea sin duplicar su D1, custom domain, apps de Access y secrets. Detalle en [`docs/guia.md`](docs/guia.md#crear-una-app-new-app).

Las apps dependen de una versión fija (`vX.Y.Z`): los crates por `git` + `tag`, los paquetes por la URL del tarball del Release. Cómo usarlo y cómo publicar una versión: [`docs/guia.md`](docs/guia.md).

## Desarrollo

Requiere Rust stable (lo fija `rust-toolchain.toml`, con `wasm32-unknown-unknown`) y Node ≥ 22.19.

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy --workspace --target wasm32-unknown-unknown -- -D warnings
cargo test --workspace
npm ci && npm run build && npm test   # incluye node --test del generador
```

La CI además genera una app con `new-app` contra el commit y corre sus checks (job `template`).
