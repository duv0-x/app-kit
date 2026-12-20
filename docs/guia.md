# Guía de app-kit

app-kit no se publica en crates.io ni en npm. Cada versión es un **tag `vX.Y.Z`** de este repo:

- los **crates** se consumen por `git` + `tag`;
- los **paquetes npm** se consumen por la URL del tarball adjunto al **GitHub Release** de ese tag.

El repo es público, así que ni `cargo` ni `npm` necesitan credenciales, tampoco en la CI de la app. Cada app fija su versión del kit y sube cuando quiere: un cambio en el kit no la toca hasta que ella actualiza.

## Usar el kit en una app

### Crates

En el `Cargo.toml` del Worker, todos los crates del kit con **el mismo tag**:

```toml
[dependencies]
kit-access = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
kit-api = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
kit-webpush = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
kit-push = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
```

Cargo clona el repo en ese tag y busca cada crate por su nombre dentro del workspace. El `Cargo.lock` de la app guarda el commit exacto.

### Paquetes npm

En el `package.json` de la web, la URL del tarball del Release:

```json
{
  "dependencies": {
    "@app-kit/ui": "https://github.com/duv0-x/app-kit/releases/download/v0.1.0/app-kit-ui-0.1.0.tgz",
    "@app-kit/push": "https://github.com/duv0-x/app-kit/releases/download/v0.1.0/app-kit-push-0.1.0.tgz",
    "@app-kit/api": "https://github.com/duv0-x/app-kit/releases/download/v0.1.0/app-kit-api-0.1.0.tgz"
  }
}
```

La forma es fija: `https://github.com/duv0-x/app-kit/releases/download/v<X.Y.Z>/app-kit-<paquete>-<X.Y.Z>.tgz`, donde `<paquete>` es el nombre sin el scope (`@app-kit/ui` → `ui`). El `package-lock.json` guarda el `integrity` del tarball, así que `npm ci` falla si alguien reemplaza el archivo del Release.

Se importan con su nombre de siempre: `import { … } from "@app-kit/ui"`.

### Subir de versión

1. Cambia el tag en **todas** las líneas de `Cargo.toml` y las URLs de `package.json` a la misma versión. Mezclar versiones del kit no está soportado.
2. `cargo update -p kit-access -p kit-api -p kit-webpush -p kit-push` y `npm install`.
3. Lee las notas del Release: en `0.x`, una versión menor puede romper la API.
4. Corre los checks de la app y commitea `Cargo.lock` y `package-lock.json`.

## kit-api

Piezas sin dominio para los handlers de `/api/*`.

### Errores: `AppError` → `{error}`

Todo 4xx/5xx es JSON `{"error": string}` (`ApiError`, con binding en `@app-kit/api`). Un handler devuelve `AppResult` y el router lo envuelve con `finish`:

```rust
use kit_api::{AppError, AppResult, finish};

async fn get_thing(req: Request, ctx: RouteContext<Session>) -> worker::Result<Response> {
    finish(get_thing_impl(req, ctx).await)
}

async fn get_thing_impl(_req: Request, ctx: RouteContext<Session>) -> AppResult {
    let id = ctx.param("id").ok_or_else(|| AppError::bad_request("id is required"))?;
    let thing = load(&ctx, id).await?.ok_or_else(|| AppError::not_found("thing"))?;
    Ok(Response::from_json(&thing)?)
}
```

- `AppError::Status(code, msg)`: el cliente ve `msg` con su código. Constructores: `bad_request` (400), `unauthorized` (401), `forbidden` (403), `not_found("thing")` (404 `thing not found`), `conflict` (409), `status(code, msg)`.
- `AppError::Internal(detalle)`: se loguea con `console_error!` y el cliente ve `internal error` con 500. `?` convierte `worker::Error`, `JsValue` y `serde_json::Error` en `Internal`. Un `Status` fuera de 400–599 también sale como 500.
- La validación de los DTOs devuelve `Result<_, String>`; el handler la responde con `.map_err(AppError::bad_request)?`.

### `Patch<T>`: ausente, `null` o valor

Para los campos de un `PATCH` que se pueden borrar. El campo lleva `#[serde(default)]` (ausente → `Keep`) y el binding se declara como opcional y nullable:

```rust
#[derive(Deserialize, TS)]
#[ts(export)]
pub struct ThingPatch {
    #[ts(optional)]
    pub name: Option<String>,                       // ausente = conservar
    #[serde(default)]
    #[ts(as = "Option<String>", optional = nullable)]
    pub note: Patch<String>,                        // ausente = conservar, null = borrar
}
// thing.note = patch.note.apply(thing.note.take());
```

### Ids

`kit_api::new_id()` devuelve un UUID v4 de `crypto.randomUUID()` del runtime (sin `getrandom`). `kit_api::id::is_uuid(s)` valida un `:id` antes de ir a D1.

### Tiempo: UTC ⇄ America/Bogota

Zona fija UTC−5, sin DST (`kit_api::time`):

| Función | Para qué |
|---|---|
| `Clock::now()` | Lectura del reloj del runtime: `ms`, `utc_iso` (`2026-12-19T13:05:00.000Z`) y `local`; `today()`, `today_str()` (`YYYY-MM-DD`) y `ym()` (`YYYY-MM`) |
| `Clock::from_ms(ms)` | Lo mismo, puro (tests y la hora programada del cron) |
| `utc_instant(field, v)` | ISO-8601 con offset de la petición → UTC `…%.3fZ`, el formato que se guarda y se compara como texto |
| `parse_date` / `fmt_date`, `parse_hhmm` / `fmt_hhmm`, `parse_ym` / `fmt_ym` | Estrictos: solo aceptan el texto exacto que formatean, años 1900–2999 |
| `add_months`, `days_in_month` | Aritmética de meses sin pánicos (`None` fuera de rango) |
| `local_day_utc_bounds`, `local_month_utc_bounds` | `[inicio, fin)` UTC de un día o mes local, para filtrar instantes guardados |

### Validación

`kit_api::validate`: `clean_text` (recorta; vacío → `None`; máximo en caracteres), `required_text`, `decimal_in_range`, `positive`, `non_negative` y `round_decimals` (quita el ruido de flotantes de una suma). Los decimales llegan como números JSON: la UI convierte el texto es-CO antes de enviar. Los montos COP son enteros y no pasan por aquí.

## kit-access

Verifica el JWT que Cloudflare Access pone en `Cf-Access-Jwt-Assertion` (RS256 contra los certs del team, `iss`, `aud`, `exp`/`nbf` con 60 s de margen) y exige su email en la allowlist.

### Configuración del Worker

| Nombre | Dónde | Valor |
|---|---|---|
| `ACCESS_TEAM_DOMAIN` | `vars` de `wrangler.jsonc` | Dominio del team, p. ej. `myteam.cloudflareaccess.com` |
| `ACCESS_AUD` | secret | AUD tag de la aplicación de Access |
| `ALLOWED_EMAILS` | secret | Emails separados por comas (mayúsculas y espacios no importan) |

Cada nombre se busca primero como secret y luego como var. Si falta alguno, o la allowlist queda vacía, todo `/api/*` responde 403 `access not configured`.

### Uso

Un gate antes del router; el email (en minúsculas) es el autor de cada escritura:

```rust
#[event(fetch)]
async fn fetch(req: Request, env: Env, _ctx: Context) -> worker::Result<Response> {
    let email = match kit_access::authenticate(&req, &env).await {
        Ok(email) => email,
        Err(e) => return e.into_response(),
    };
    Router::with_data(Session { email })
        .get("/api/me", |_, ctx| Response::from_json(&kit_access::Me { email: ctx.data.email.clone() }))
        // …
        .run(req, env)
        .await
}
```

Respuestas:

| Caso | Status | `error` |
|---|---|---|
| Falta configuración | 403 | `access not configured` |
| Sin header | 403 | `missing access token` |
| JWT mal formado, firma, `iss`, `aud` o expiración inválidos | 403 | `invalid access token` |
| Email fuera de la allowlist o ausente | 403 | `email not allowed` |
| Los certs del team no responden | 502 | `access certs unavailable` |

Los certs se guardan 10 minutos por isolate; ante un `kid` desconocido (rotación) se vuelven a pedir una vez. `kit_access::verify(token, keys, cfg, now_secs)` es puro, para probar la lógica sin runtime. `Me {email}` tiene binding en `@app-kit/api`.

En Access, la app necesita su política Allow con los mismos emails y una app aparte con *Bypass* para `/manifest.webmanifest` e `/icons/*` (la PWA los pide sin cookie).

## Bindings TypeScript (ts-rs)

Los DTOs del kit se exportan con `ts-rs` a `packages/<paquete>/src/types/` cuando corre `cargo test` (`.cargo/config.toml` fija `TS_RS_EXPORT_DIR=packages`) y se commitean; la CI falla si `cargo test` deja cambios ahí. Hoy: `ApiError` (kit-api) y `Me` (kit-access) en `@app-kit/api`, que los re-exporta (`import type { ApiError, Me } from "@app-kit/api"`). Un DTO borrado o renombrado deja su `.ts` huérfano: la CI borra los bindings antes de `cargo test`, así que también lo detecta.

## Publicar una versión del kit

1. En `master`, con la CI en verde, decide la versión (semver; en `0.x`, un cambio incompatible sube la menor).
2. Crea y empuja el tag:

   ```bash
   git fetch origin
   git tag -a v0.1.0 origin/master -m "v0.1.0"
   git push origin v0.1.0
   ```

3. `release.yml` corre la CI completa y, si pasa:
   - pone la versión del tag en cada paquete (en el repo quedan en `0.0.0`: el tag es la única fuente de la versión);
   - compila y empaqueta con `npm pack` → `app-kit-<paquete>-X.Y.Z.tgz`;
   - crea el GitHub Release del tag con los tarballs adjuntos y notas generadas.

   Síguelo con `gh run watch` y comprueba los assets con `gh release view v0.1.0 --json assets --jq '.assets[].name'`.
4. Un tag con sufijo (`v0.2.0-rc.1`) sale como **prerelease**: sirve para probar una versión desde una app antes de la final.

Un tag no se mueve. Si un release salió mal, se publica el siguiente parche. Para borrar un tag de prueba con su Release: `gh release delete v0.0.1-rc.1 -R duv0-x/app-kit --cleanup-tag -y`.

### Dependencias entre paquetes del kit

Si un paquete llega a depender de otro (por ejemplo, `@app-kit/push` de `@app-kit/api`), esa dependencia tiene que apuntar al tarball del **mismo** tag, y `release.yml` deberá reescribirla al publicar (hoy no hace falta: ningún paquete depende de otro). Mientras tanto, prefiere `peerDependencies` y deja que la app instale los dos.
