# CLAUDE.md — app-kit

Stack base, módulos reutilizables y generador de web apps sobre Cloudflare Workers (Rust `workers-rs` + D1 + Access, React 19 + Vite + PWA). Repo **público**: sin datos, secretos ni dominio de ninguna app. Spec en Scriba: `docs/specs/2026-12-20-home-finanzas-y-mercado.md` (§3 y §4.1); ADR-047. Origen del código: ohmydog (`/Users/lx-duv0-x/Documents/Repositories/ohmydog`).

## Estructura

- `crates/*`: workspace de cargo (edición 2024). `kit-access` (JWT de Access y allowlist), `kit-api` (`AppError` → `{error}`, `Patch<T>`, ids, reloj UTC ⇄ Bogotá), `kit-webpush` (RFC 8291/8292), `kit-push` (suscripciones, `push_log`, envío).
- `packages/*`: workspace de npm (TypeScript, ESM). `@app-kit/ui` (tokens, temas, shell PWA), `@app-kit/push` (service worker y cliente), `@app-kit/api` (cliente `fetch`). Cada uno compila con `tsc` a `dist/` (lo único que se empaqueta) y se prueba con Vitest (`src/**/*.test.ts[x]`). `@app-kit/ui` copia además su CSS a `dist/` (`scripts/copy-css.mjs`) y lo exporta como `@app-kit/ui/styles.css`.
- `template/`: la app que genera `new-app`, con los marcadores `__APP_NAME__`, `__APP_DOMAIN__` y los de `wrangler.jsonc` (`__CLOUDFLARE_ACCOUNT_ID__`, `__D1_DATABASE_ID__`, `__ACCESS_TEAM_DOMAIN__`, `__VAPID_PUBLIC_KEY__`). Fija la versión del kit (`tag = "vX.Y.Z"` y las URLs de los tarballs): al publicar una versión se actualiza ahí primero. No es parte de los workspaces del kit.
- `new-app/` + `bin/new-app`: el generador (Node ESM, sin dependencias). `render.mjs` (copia sin pisar), `cloudflare.mjs` (recursos idempotentes por la API v4), `vapid.mjs`, `run.mjs`, `cli.mjs`. Tests con `node --test` y una API falsa (`fake-cloudflare.mjs`): `npm run test:new-app`. El job `template` de la CI genera `demo` contra el commit (`--kit-path`, `--kit-tarballs`) y corre sus checks.
- `docs/design.md` + `docs/design/contrast.py`: design system base (tokens, temas, componentes, reglas) y su comprobación de contraste AA, que corre la CI.
- `docs/guia.md`: cómo consume una app el kit y cómo se publica una versión. Léela antes de tocar el versionado.
- Rama default: `master`.

## Reglas del stack

Las de ohmydog, sin su dominio. El kit **no tiene dominio**: nada de medicinas, finanzas ni mercado. Si un módulo necesita algo de la app, lo recibe como parámetro, trait o callback (los *jobs* de push, la allowlist, el `aud` de Access).

- **Sin `unwrap()`/`expect()`/panics** fuera de los tests: un panic en Wasm tumba el isolate. Lo hace cumplir clippy (`unwrap_used`, `expect_used` en `[workspace.lints]`; `clippy.toml` los permite en `#[test]` y `#[cfg(test)]`). Los tests de integración (`tests/*.rs`) no entran en ese permiso: cada archivo empieza con `#![allow(clippy::unwrap_used, clippy::expect_used)]`. Los errores se devuelven tipados y la API los responde como JSON `{error: string}` con 4xx/5xx.
- **DTOs con `ts-rs`**: todo tipo que cruza la API se define en Rust con `#[ts(export)]`, y el paquete npm que lo usa trae los bindings generados y commiteados. Nunca se escriben a mano en TypeScript. `.cargo/config.toml` pone `TS_RS_EXPORT_DIR=packages` y cada tipo elige su paquete con `#[ts(export, export_to = "<paquete>/src/types/")]`; `cargo test` los regenera y la CI falla si quedan cambios sin commitear en `packages/`.
- Instantes en UTC ISO-8601. Fechas y horas locales en `America/Bogota` (UTC−5 fijo, sin DST).
- Montos COP como enteros (pesos).
- **wasm32 sin `getrandom`**: `p256`, `aes-gcm` y similares van sin default features; la aleatoriedad viene de `crypto.getRandomValues`. `cargo tree --workspace --target wasm32-unknown-unknown -e normal --prefix none --format '{p}' | grep '^getrandom '` no debe encontrar nada (la CI lo comprueba así; `cargo tree -i getrandom` no sirve como guardia: sale con error y sin salida tanto si no está como si hay dos versiones).
- Node ≥ 22.19 (wrangler 4). `.nvmrc` = 22.
- **UI** (`@app-kit/ui`, `@app-kit/push`): consulta `npx -y modern-web-guidance@latest search|retrieve` para cada patrón, y sigue `docs/design.md` (design system base). La demo de `@app-kit/ui` (`npm run demo -w @app-kit/ui`, `?tema=`/`?modo=`/`?estado=`) sirve para ver y capturar los cambios en los tres temas.
- **Compatibilidad**: el kit lo consumen apps con la versión fijada. Un cambio que rompe la API pública de un crate o paquete sube la versión menor mientras estemos en `0.x` y se anota en las notas del release.

## Antes de commitear

```bash
cargo fmt --all --check
cargo clippy --workspace --all-targets -- -D warnings
cargo clippy --workspace --target wasm32-unknown-unknown -- -D warnings
cargo test --workspace
npm ci && npm run build && npm test
python3 docs/design/contrast.py
```

Es lo mismo que corre `.github/workflows/ci.yml` (jobs `rust` y `npm`) en cada PR y en `master`.

Si tocas `template/`, `new-app/` o la API pública de un módulo, corre también el guion del job `template` de `.github/workflows/ci.yml` (generar `demo` en un directorio temporal y correr sus checks).

## Publicar una versión

Un solo tag `vX.Y.Z` (o `vX.Y.Z-rc.N`) sobre `master` publica crates y paquetes: `release.yml` corre la CI, pone la versión del tag en los paquetes (en el repo quedan en `0.0.0`), empaqueta con `npm pack` y crea el GitHub Release con un tarball por paquete, `app-kit-<paquete>-X.Y.Z.tgz`. Con un sufijo `-…` el Release sale como prerelease. Detalle en `docs/guia.md`.
