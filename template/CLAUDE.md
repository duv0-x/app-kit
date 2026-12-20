# CLAUDE.md — __APP_NAME__

App web en `https://__APP_DOMAIN__`, generada con [app-kit](https://github.com/duv0-x/app-kit) (`new-app`). El kit trae la autenticación, los errores de la API, el push, el shell PWA y los temas; esta app pone el dominio.

## Stack

- `worker/`: Rust + `workers-rs` 0.9, compilado con `worker-build` (lo invoca wrangler). D1 `DB` (base `__APP_NAME__`), cron `* * * * *` (`worker/src/jobs.rs`). Usa los crates `kit-access`, `kit-api` y `kit-push` por `git` + `tag`.
- `web/`: Vite + React 19 + TypeScript (npm workspace). Usa `@app-kit/ui`, `@app-kit/push` y `@app-kit/api` por la URL del tarball del Release del mismo tag.
- `migrations/`: D1. `0001_push.sql` es la de `kit-push` (`push_subscriptions`, `push_log`); las de la app siguen desde `0002`.
- Rama default: `master`. La CI (`.github/workflows/ci.yml`) corre los checks en cada PR y, en `master`, aplica las migraciones y despliega (`wrangler deploy --message <sha>`).

## Reglas del stack

- **Sin `unwrap()`/`expect()`/panics fuera de los tests**: un panic en Wasm tumba el isolate (clippy lo prohíbe en `worker/Cargo.toml`). Errores de la API: `kit_api::AppError` → JSON `{error: string}` con 4xx/5xx (`kit_api::finish` en cada handler).
- **DTOs con `ts-rs`**: todo tipo que cruza la API se define en Rust con `#[derive(TS)] #[ts(export)]`; nunca a mano en `web/`. `cargo test` en `worker/` los escribe en `web/src/api/types/` y se commitean; la CI falla si quedan cambios.
- Instantes en UTC ISO-8601. Fechas y horas locales en `America/Bogota` (UTC−5 fijo, sin DST): `kit_api::time` y `kit_api::Clock`.
- Montos COP como enteros (pesos).
- **wasm32 sin `getrandom`**: crates de criptografía sin default features; la aleatoriedad viene de `crypto.getRandomValues`. La CI lo comprueba con `cargo tree`.
- Node ≥ 22.19 (wrangler 4). `.nvmrc` = 22.
- **UI**: consulta `npx -y modern-web-guidance@latest search|retrieve` para cada patrón, y sigue el design system del kit (`docs/design.md` de app-kit) y el `docs/design.md` de esta app cuando exista (pantallas, wireframes y estados).
- Probar la API en local: `wrangler dev` no tiene JWT de Access, así que se prueba en una copia fuera del repo con `kit_access::authenticate` reemplazado por un email fijo. **Nunca** se commitea un bypass de Access.

## Antes de commitear

```bash
cd worker
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo clippy --target wasm32-unknown-unknown -- -D warnings
cargo test
cd .. && npm run build
```

## Configuración del Worker

| Nombre | Dónde | Qué es |
|---|---|---|
| `ACCESS_TEAM_DOMAIN` | `vars` | Dominio del team de Access (`<team>.cloudflareaccess.com`) |
| `ACCESS_AUD` | secret | AUD de la app de Access `__APP_NAME__` |
| `ALLOWED_EMAILS` | secret | Emails permitidos, separados por comas: los mismos de la política de Access |
| `VAPID_PUBLIC_KEY`, `VAPID_SUBJECT` | `vars` | Llave pública VAPID y `https://__APP_DOMAIN__` |
| `VAPID_PRIVATE_KEY` | secret | Su par privado; en local, en `.dev.vars` (ignorado por git) |

Access tiene dos apps: `__APP_NAME__` (OTP, sesión de 30 días, Allow con los emails) y `__APP_NAME__-pwa` (Bypass de `/manifest.webmanifest` e `/icons/*`, que la PWA pide sin cookie). Para sumar o quitar a alguien hay que cambiar la política **y** `ALLOWED_EMAILS`. `new-app` (de app-kit) crea o actualiza todo esto sin duplicar si se vuelve a correr.

## Subir de versión del kit

Cambia el tag en **todas** las líneas `kit-*` de `worker/Cargo.toml` y las tres URLs `@app-kit/*` de `web/package.json` a la misma versión, corre `cargo update -p kit-access -p kit-api -p kit-push` (en `worker/`) y `npm install`, lee las notas del Release (en `0.x` una versión menor puede romper la API) y corre los checks.
