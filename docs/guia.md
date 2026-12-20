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

Se importan con su nombre de siempre: `import { … } from "@app-kit/ui"`. El CSS de `@app-kit/ui` se importa una vez, en el `main.tsx` de la web: `import "@app-kit/ui/styles.css"` (Vite resuelve los `@import` de Fontsource que trae). El `index.html` lleva el script del tema antes de pintar (`THEME_BOOT_SCRIPT`, ver `docs/design.md` § Temas).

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

## kit-webpush y kit-push

Web Push sin el crate `web-push` (necesita OpenSSL y no compila a Wasm), con RustCrypto y **sin `getrandom` en wasm32**.

- **`kit-webpush`** es puro: cifrado `aes128gcm` (RFC 8291) y JWT VAPID ES256 (RFC 8292). La aleatoriedad (llave efímera y salt) y la hora entran como argumentos; sus tests incluyen el vector del RFC 8291. `check_endpoint` solo acepta `https` en los servicios de push de los navegadores (FCM, Mozilla, Apple, Windows): el Worker hace POST a la URL que manda el cliente, así que no hay SSRF a otra cosa.
- **`kit-push`** es el runtime: rutas de suscripción, reclamo en `push_log`, envío, limpieza y reintento. La app solo arma los *jobs*.

### Tablas

`kit_push::MIGRATION` (el archivo `crates/kit-push/migrations/0001_push.sql`) crea `push_subscriptions` (una fila por dispositivo, única por `endpoint`, con el email del usuario y `last_error`) y `push_log (kind, ref, sent_at, PRIMARY KEY (kind, ref))`. La plantilla la copia como `migrations/0001`.

### Configuración del Worker

| Nombre | Tipo | Qué es |
|---|---|---|
| `VAPID_PUBLIC_KEY` | var | Llave pública (base64url, P-256 sin comprimir). Debe ser la de la privada: si no, `GET /api/push/vapid-public-key` responde 500 |
| `VAPID_PRIVATE_KEY` | secret | Escalar P-256 de 32 bytes en base64url (`npx web-push generate-vapid-keys`) |
| `VAPID_SUBJECT` | var | `mailto:…` o la URL `https://` de la app |

Sin `VAPID_PRIVATE_KEY` o `VAPID_SUBJECT`, la llave pública responde 503 y el cron no envía nada (lo loguea).

### Rutas

Detrás del gate de `kit-access`, con el email de la sesión:

```rust
use kit_api::finish;

router
    .get_async("/api/push/vapid-public-key", |_req, ctx| async move {
        finish(kit_push::routes::vapid_public_key(&ctx.env).await)
    })
    .post_async("/api/push/subscriptions", |mut req, ctx| async move {
        let db = ctx.env.d1("DB")?;
        finish(kit_push::routes::subscribe(&mut req, &db, &ctx.data.email).await)
    })
    .delete_async("/api/push/subscriptions", |mut req, ctx| async move {
        let db = ctx.env.d1("DB")?;
        finish(kit_push::routes::unsubscribe(&mut req, &db).await)
    })
```

| Ruta | Cuerpo | Respuesta |
|---|---|---|
| `GET /api/push/vapid-public-key` | — | `{key}` (`VapidPublicKey`); 503 sin config |
| `POST /api/push/subscriptions` | `PushSubscription.toJSON()` (`PushSubscriptionInput`) | 204; upsert por `endpoint` (cambia llaves y dueño, limpia `last_error`); 400 si el endpoint no es un servicio de push o las llaves no son válidas |
| `DELETE /api/push/subscriptions` | `{endpoint}` (`PushUnsubscribe`) | 204, también si no existía |

Son las formas que usa `@app-kit/push`.

### Jobs desde el cron

Un `PushJob` es un push: `kind` y `ref` (la llave en `push_log`), el `PushMessage` (`title`, `body`, `url`, y `tag = "<kind>:<ref>"`, para que un repetido reemplace la notificación en vez de apilarse), la audiencia, `TTL` (12 h por defecto) y `Urgency` (`normal`):

```rust
use kit_push::{Audience, PushJob, Urgency};

#[event(scheduled)]
async fn scheduled(_ev: ScheduledEvent, env: Env, _ctx: ScheduleContext) {
    if let Err(e) = cron(&env).await {
        console_error!("cron: {e}");
    }
}

async fn cron(env: &Env) -> Result<(), AppError> {
    let db = env.d1("DB")?;
    kit_push::prune_log(&db, kit_push::LOG_RETENTION_DAYS).await?;
    let jobs: Vec<PushJob> = recordatorios_de_hoy(&db) // de la app
        .await?
        .into_iter()
        .map(|r| {
            PushJob::new("reminder", format!("{}@{}", r.id, r.date), Audience::All,
                "Recordatorio", r.title, "/")
                .with_ttl(6 * 60 * 60)
                .with_urgency(Urgency::High)
        })
        .collect();
    kit_push::send_jobs(env, &db, &jobs).await?;
    Ok(())
}
```

Qué hace `send_jobs` con cada job:

1. Sin jobs, sin suscripciones o sin config VAPID no hace nada (y no reclama: un dispositivo que se suscribe un minuto después todavía recibe lo que la app siga generando).
2. **Reclama** `(kind, ref)` con `INSERT … ON CONFLICT DO NOTHING RETURNING`: solo el primer cron que llega envía, aunque dos ejecuciones se solapen. Generar el mismo job cada minuto es seguro.
3. Lo envía a los destinatarios: con `Audience::email(…)`, las suscripciones de ese email, o todas si no tiene ninguna; con `Audience::All`, todas. Cifra cada envío con llave efímera y salt nuevos (`crypto.getRandomValues`).
4. Por suscripción: 2xx limpia `last_error`; **404/410 la borra** (el navegador la dio de baja); otro error lo guarda en `last_error`.
5. Si **nadie** lo recibió y hubo fallos o suscripciones borradas, **libera el reclamo**: el siguiente minuto lo reintenta (con las suscripciones que queden). Si al menos un dispositivo lo recibió, queda enviado.

Un job que falla (por ejemplo, D1 al reclamar) se loguea y no detiene a los demás. `send_jobs` devuelve un `JobReport` por cada job que llegó a intentarse (`kind`, `reference`, `claimed`, `delivered`, `failed`, `gone`, `released`); los que fallan solo se loguean, y sin suscripciones o sin config la lista sale vacía. Empareja por `kind` y `reference`, no por posición.

La app decide **cuándo** generar cada job, con ventanas que toleren minutos de cron perdidos (p. ej. `09:00 ≤ ahora < 09:15` local). `kit_push::logged_since(&db, desde)` da los `(kind, ref)` ya reclamados si quiere saltarse trabajo; no hace falta para la idempotencia. `prune_log` borra el log viejo: un `ref` que se repita después de la retención volvería a salir, así que los `ref` llevan la fecha.

### Probar sin Workers

El envío es genérico sobre `PushStore` (dónde viven suscripciones y reclamos) y `PushTransport` (cómo sale el POST): `kit_push::send_all` con un store sobre SQLite y un servicio de push falso corre en `cargo test`. Las sentencias están en `kit_push::sql`; `crates/kit-push/tests/claim.rs` es el ejemplo.

## Bindings TypeScript (ts-rs)

Los DTOs del kit se exportan con `ts-rs` a `packages/<paquete>/src/types/` cuando corre `cargo test` (`.cargo/config.toml` fija `TS_RS_EXPORT_DIR=packages`) y se commitean; la CI falla si `cargo test` deja cambios ahí. Hoy: `ApiError` (kit-api) y `Me` (kit-access) en `@app-kit/api`, que los re-exporta (`import type { ApiError, Me } from "@app-kit/api"`), y los DTOs de push (kit-push: `VapidPublicKey`, `PushKeys`, `PushSubscriptionInput`, `PushUnsubscribe`, `PushMessage`) en `@app-kit/push`. Los imports entre bindings terminan en `.js` (`TS_RS_IMPORT_EXTENSION=js`), para que los paquetes también compilen con `moduleResolution: nodenext`. Un DTO borrado o renombrado deja su `.ts` huérfano: la CI borra los bindings antes de `cargo test`, así que también lo detecta.

## Cliente de la API: `@app-kit/api`

```ts
import { apiFetch, apiSend, ApiRequestError } from "@app-kit/api";
import { useApi } from "@app-kit/api/react"; // solo si la app usa React (peer: react ^19)

const me = await apiFetch<Me>("/api/me");                 // GET, JSON tipado con los bindings de ts-rs
await apiSend<void>("DELETE", `/api/items/${id}`);        // POST/PUT/PATCH/DELETE con cuerpo JSON
const { data, error, loading, reload, refresh } = useApi<Item[]>("/api/items");
```

- Un error del Worker (`{"error": "…"}` con 4xx/5xx) llega como `ApiRequestError` con `status`, `message` (el texto de `error`) y `body` (el JSON entero). Sin red, `status` es `0`.
- **Access**: sin sesión, Access responde un 302 a su login (otro origen) que `fetch` no puede seguir. El cliente pide con `redirect: "manual"`, y ante ese redirect, o un 401/403 que no trae el `{error}` del Worker, **recarga la página** para que Access pida el login. La promesa queda pendiente mientras recarga, así la pantalla sigue en «cargando» en vez de mostrar un error. Recarga como mucho una vez por minuto (`sessionStorage`, clave `app-kit-access-reload`): si el login sigue fallando, se ve el error. Los 403 propios del Worker (email fuera de la allowlist) son errores normales.
- `useApi(path)`: `null` no pide nada; `reload()` vuelve a pedir conservando los datos (la pantalla puede mostrarlos bajo el indicador de carga o el error); `refresh()` pide en segundo plano, sin estado de carga.

## Notificaciones push: `@app-kit/push`

El backend es `kit-push` (`GET /api/push/vapid-public-key`, `POST`/`DELETE /api/push/subscriptions`). El paquete tiene dos entradas: `@app-kit/push/sw` para el service worker y `@app-kit/push` para la página. No depende de `@app-kit/api`.

### 1. Registrar el service worker

Un `web/src/sw.ts` de la app:

```ts
import { installPushServiceWorker } from "@app-kit/push/sw";

installPushServiceWorker({
  // La notificación sin payload (o que no parsea), y adónde va un toque con una URL de otro origen.
  fallback: { title: "home", body: "Toca para abrir.", url: "/", tag: "home" },
  icon: "/icons/icon-192.png",
  // badge: "/icons/badge-96.png", lang: "es-CO" (por defecto)
});
```

Es solo push: no cachea ni intercepta `fetch` (las apps son solo online). Instala `push` (una notificación visible por push, como exigen iOS y Chrome), `notificationclick` (enfoca una ventana de la app y navega, o abre una; solo URLs del mismo origen) y `pushsubscriptionchange` (vuelve a suscribirse y se lo dice al Worker).

En Vite, el SW es **una segunda entrada**, emitida como `/sw.js` sin hash para que su scope sea `/`:

```ts
// vite.config.ts
build: {
  rollupOptions: {
    input: {
      main: fileURLToPath(new URL("./index.html", import.meta.url)),
      sw: fileURLToPath(new URL("./src/sw.ts", import.meta.url)),
    },
    output: {
      entryFileNames: (chunk) => (chunk.name === "sw" ? "sw.js" : "assets/[name]-[hash].js"),
    },
  },
},
```

`@app-kit/push/sw` no importa nada en runtime, así que `sw.js` sale como un script clásico, sin `import` (Safari lo registra así). No importes en `sw.ts` módulos que también use la página: Rollup sacaría un chunk común y `sw.js` tendría un `import`. Comprueba con `grep -c import dist/sw.js` → `0`.

El SW corre en un `ServiceWorkerGlobalScope`: compílalo con un `tsconfig.sw.json` (`"lib": ["ES2022", "WebWorker"]`, `"types": []`, `"include": ["src/sw.ts"]`) y excluye `src/sw.ts` del `tsconfig.json` de la página (lib DOM).

### 2. Al abrir la app

```ts
import { apiFetch, apiSend } from "@app-kit/api";
import { onNavigate, registerAndSync, type PushOptions } from "@app-kit/push";

// Con el cliente de @app-kit/api, las llamadas de push también manejan la sesión de Access.
export const push: PushOptions = { api: { get: apiFetch, send: apiSend } };

void registerAndSync(push);
// Toque en una notificación con una ventana que el SW no controla: la URL completa (con su query y hash).
onNavigate((url) => location.assign(url));
```

`registerAndSync` registra el SW y re-sincroniza la suscripción: si la llave VAPID rotó, la rehace; si existe, la reenvía (upsert); si se perdió y el dispositivo la tenía activada (Safari no dispara `pushsubscriptionchange`), se suscribe otra vez. **Nunca pide permiso** y sus errores solo van a la consola.

`PushOptions` también acepta `swUrl` (`/sw.js`), `scope` (`/`) y `storageKey` (`app-kit-push-enabled`, en `localStorage`). Sin `api`, usa un `fetch` del mismo origen.

### 3. Activar desde Ajustes

```ts
import { disablePush, enablePush, pushState, type PushState } from "@app-kit/push";

const state: PushState = await pushState(push); // "unsupported" | "install" | "blocked" | "on" | "off"

button.onclick = () => {
  // Directo en el handler del toque: enablePush pide el permiso antes de cualquier await (iOS lo exige).
  enablePush(push).then(setState, showError);
};
```

- `install`: iPhone o iPad fuera de la app instalada. iOS (16.4+) solo da push a la PWA en la pantalla de inicio: muestra cómo instalarla.
- `blocked`: el permiso se negó; solo se cambia en los ajustes del sistema.
- `enablePush` devuelve `on`, `off` (se cerró el diálogo) o `blocked`. Si el Worker no guarda la suscripción, la deshace y lanza el error: nunca queda un «activadas» que no recibe nada.
- `disablePush` borra la fila del Worker y la suscripción del navegador.

No llames a `enablePush` después de otro `await` del handler (por ejemplo, tras pedir algo a la API): iOS ya no lo considera parte del toque y rechaza el permiso.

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

Si un paquete llega a depender de otro (por ejemplo, `@app-kit/push` de `@app-kit/api`), esa dependencia tiene que apuntar al tarball del **mismo** tag, y `release.yml` deberá reescribirla al publicar (hoy no hace falta: ningún paquete depende de otro). Mientras tanto, prefiere `peerDependencies` o inyectar lo que haga falta, y deja que la app instale los dos: `@app-kit/push` recibe el cliente de `@app-kit/api` como opción (`api`) en vez de importarlo.
