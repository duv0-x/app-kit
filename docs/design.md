# Diseño — app-kit (design system base)

Fuente de verdad visual del kit: tokens, temas, shell PWA y componentes de `@app-kit/ui`. Todo issue de UI del kit, y de cualquier app que lo consuma, sigue este documento.

- Derivado del design system de ohmydog (2026-12-20), sin su dominio.
- Spec: `docs/specs/2026-12-20-home-finanzas-y-mercado.md` en Scriba (§3 y §4.1). ADR-047 (el kit) y ADR-044 (temas: bloques de tokens, sin `light-dark()`, iOS ≥ 15.4).
- Sistema visual: **Evangelion UI** (EVA-UI), MIT, más dos temas propios, **Salvia** y **Durazno**, que son solo CSS sobre los mismos componentes.
- Contraste comprobado con [`design/contrast.py`](design/contrast.py) (§8).

Índice: [1. Cómo lo usa una app](#1-cómo-lo-usa-una-app) · [2. EVA-UI y la capa del kit](#2-eva-ui-y-la-capa-del-kit) · [3. Tokens](#3-tokens) · [4. Temas](#4-temas) · [5. Componentes](#5-componentes) · [6. Estructura de pantalla y estados](#6-estructura-de-pantalla-y-estados) · [7. Reglas](#7-reglas) · [8. Contraste](#8-contraste) · [9. Qué no va en el kit](#9-qué-no-va-en-el-kit)

---

## 1. Cómo lo usa una app

- **Paquete**: `@app-kit/ui` (React 19, ESM), con la versión fijada (ver `docs/guia.md`). Trae los componentes del kit, los de EVA-UI re-exportados y una sola hoja de estilos:

  ```ts
  import "@app-kit/ui/styles.css"; // EVA-UI + ajustes del kit + temas Salvia y Durazno + fuentes
  import { AppShell, Layout, Screen } from "@app-kit/ui";
  ```

- **Raíz**: toda la app dentro de `<AppShell appName="…">`; las rutas dentro de `<Layout nav={…}>`; cada pantalla empieza con `<Screen title="…">`.
- **`index.html`**: `viewport-fit=cover`, `<meta name="color-scheme" content="dark">`, `<meta name="theme-color" content="#060405">`, `apple-mobile-web-app-status-bar-style` = `black-translucent`, y el script de tema inline **antes** de cualquier hoja (`THEME_BOOT_SCRIPT`, §4).
- **El `docs/design.md` de cada app hereda este** y solo agrega lo suyo:
  - una línea al inicio: «Hereda `docs/design.md` de app-kit vX.Y.Z»;
  - la tabla **pantalla → componentes** (qué pieza del kit o de EVA-UI usa cada pantalla y con qué tonos o textos);
  - los **wireframes** a 390 × 844 de cada pantalla, con sus estados **vacío, carga y error** (o «los comunes» si no cambian);
  - sus reglas propias (si las hay), que nunca contradicen las de §7.
  
  No repite tokens, temas, reglas ni tablas de contraste: si necesita un color o una pieza que el kit no tiene, se propone en el kit (si es genérica) o se define en la app con su propio prefijo.

---

## 2. EVA-UI y la capa del kit

### EVA-UI

- **Evangelion UI** (https://www.ff.bio/ui/evangelion), licencia **MIT**, React 19. Se distribuye como shadcn registry (`https://www.ff.bio/r/eva-<nombre>.json`); el kit lo **vendoriza** en `packages/ui/src/evangelion/` (shell, tema, fuentes, hojas `styles/*.css`, piezas con código). Se conservan los avisos `License: MIT` de cada archivo.
- Va sobre **`@ui-sdk/react` 0.1.0-beta.24** (y `@ui-sdk/core`): los primitivos accesibles (Button, Dialog, Alert Dialog, Radio Group, Segmented Control, Checkbox, Switch, Tabs, Select, Toggle Group…). EVA-UI no trae código para ellos: son markup sobre `@ui-sdk/react/<primitivo>` con las clases `eu-*`, cuyo estilo viene en la hoja base.
- **Sin Tailwind**: todo el estilo es CSS propio (`eu-*`).
- **Fuentes locales** (Fontsource, SIL OFL; sin CDN): Barlow Condensed, League Gothic y Share Tech Mono en Evangelion; **Nunito** variable en Salvia y Durazno. El `fonts.ts` original (`next/font/google`) se reemplaza por imports de Fontsource.
- **Fuera del kit**: los temas Modern y Mono de EVA-UI, el post-procesado WebGPU, el sonido (`sfx.ts`) y `post-sync.ts` (quitados: nada los usa) y las piezas decorativas sin uso (Hex Field, Emergency, System Map…).
- Los archivos vendorizados **no se editan** salvo `fonts.ts` y los `import "./styles/…css"` de los `.tsx`, que se quitaron: el CSS lo junta `@app-kit/ui/styles.css`. Toda corrección va en la capa del kit (detalle en `packages/ui/src/evangelion/README.md`).

### La capa del kit

`packages/ui/src/styles/` (sale en `@app-kit/ui/styles.css`), importada después de EVA-UI:

1. **Ajustes de Evangelion**: contraste (rojo como texto `--ak-alert-text`, texto blanco sobre rojo `--ak-on-alert`, borde de controles ámbar al 62 %), táctil ≥ 44 px, campos a 16 px, la pestaña actual de la barra inferior, Alert Flash finito (`.ak-af-strip`).
2. **Piezas propias** que EVA-UI no trae, con prefijo `ak-`: cabecera (`.ak-header`), barra inferior (`.ak-nav`), contenido (`.ak-main`), tarjeta (`.ak-card`: fondo `--eu-surface`, borde 1.5 px `--eu-border-soft`, radio 0 en Evangelion), sección (`.ak-section`), hoja (`.ak-sheet`), región de toasts (`.ak-toasts`), segmentado a ancho completo (`.ak-seg-full`), tarjetas de tema (`.ak-theme-card`, `.ak-swatch`).
3. **Temas Salvia y Durazno**: redefinen `--eu-*`, `--sy-*`, `--af-*` y `--ak-*` y unas reglas de forma, solo bajo `:root[data-ak-theme]` (§4).

Los componentes React del kit (§5) solo usan estas clases y los tokens: ningún color escrito a mano.

---

## 3. Tokens

### De EVA-UI

| Prefijo | Dónde | Qué |
|---|---|---|
| `--eu-*` | `.eu-shell` | Base: `bg`, `surface`, `surface-2`, `ink`, `muted`, `accent`, `accent-ink`, `border`, `border-soft`, `mint` (ok), `blue` (2.ª serie), `alert` (relleno y borde), `alert-lift` (texto sobre `alert`), `glow`, `alert-glow` |
| `--sy-*` | `.eu-sync`, `.eu-sync-part` | Status Plate y Stat Tile: `frame`, `frame-soft`, `grid`, `ink`, `ref`, `muted`, `bg`, `lock`, `drift`, `out`, `out-ink`, `mint`, `band`, `band-edge` y las fuentes `label`, `num`, `mono` |
| `--af-*` | `.eu-af` | Alert Flash: `ground`, `ink` (la banda), `field` y `word` (la palabra), `red`, `rule` |
| `--eva-*` | `.eva-fonts` | Familias: `telop` (UI), `display` (números grandes), `mono` (datos), `wide` |

### Del kit (`--ak-*`)

| Token | Para qué | Evangelion |
|---|---|---|
| `--ak-accent-soft` | fondo de la pestaña actual y de selecciones suaves | — (no se usa) |
| `--ak-ok-soft` | fondo de la Status Plate `ok` | — |
| `--ak-warn` | texto y borde de aviso (Status Plate `warn`, «Aviso») | — |
| `--ak-warn-soft` | fondo de aviso | — |
| `--ak-alert-text` | **rojo como texto** (nunca `--eu-alert`) | `#FF4A3D` |
| `--ak-alert-soft` | fondo de Alert `emergency` y banda de Alert Flash | — |
| `--ak-on-alert` | texto sobre relleno `--eu-alert` (Status Plate `alert`, Button `emergency`) | `#FFFFFF` |
| `--ak-statusbar` | franja bajo la barra de estado de iOS | — (no existe) |

En Evangelion el kit además sube `--eu-border` a ámbar al 62 % (`rgba(240, 135, 36, 0.62)`).

### Mapeo de los temas (4 modos)

Colores sólidos, sin alpha. Los mismos valores están en `contrast.py` y en la hoja de temas.

| Token | De (shadcn) | Salvia claro | Salvia oscuro | Durazno claro | Durazno oscuro |
|---|---|---|---|---|---|
| `--eu-bg` | `background` | `#F8F7F4` | `#121614` | `#FFF9F5` | `#2A2024` |
| `--eu-surface` | `card` | `#FFFFFF` | `#191E1B` | `#FFFFFF` | `#342A2F` |
| `--eu-surface-2` | `muted` | `#EFEDE7` | `#212823` | `#FDEEE6` | `#3E3338` |
| `--eu-ink` | `foreground` | `#2E3832` | `#D9E0DA` | `#3D3436` | `#EFE4DE` |
| `--eu-muted` | `muted-foreground` | `#5D6470` | `#A9B3AB` | `#6E6461` | `#CDBDB4` |
| `--eu-accent` | `primary` | `#4E6B57` | `#9DB8A4` | `#9C5643` | `#F2B79C` |
| `--eu-accent-ink` | `primary-foreground` | `#FFFFFF` | `#121614` | `#FFFFFF` | `#2A2024` |
| `--ak-accent-soft` | `accent` / `secondary` | `#E3EBE3` | `#2A3A2F` | `#FCE9DF` | `#4A3833` |
| `--eu-border` (controles) | `input` / `ring` | `#848F86` | `#6E7D72` | `#9A837C` | `#9A847D` |
| `--eu-border-soft` | `border` | `#E3E0D9` | `#2C352F` | `#F2DDD2` | `#4A3D42` |
| `--eu-mint` (ok) | — (propio) | `#2D6E47` | `#86CFA0` | `#3A6B4B` | `#8FD3A6` |
| `--ak-ok-soft` | — | `#E1F0E5` | `#1E3326` | `#E4F0E6` | `#24352B` |
| `--ak-warn` | — | `#80600F` | `#E0C171` | `#7F5F14` | `#E8C67E` |
| `--ak-warn-soft` | — | `#F6EDD3` | `#3A321C` | `#F7ECD2` | `#453A26` |
| `--eu-blue` (2.ª serie) | `chart-*` (ajustado) | `#3F6496` | `#93B2E6` | `#4A6699` | `#A3BCEB` |
| `--eu-alert` (relleno y borde) | `destructive` | `#C0392B` | `#F28B82` | `#C0392B` | `#F28B82` |
| `--eu-alert-lift` (texto sobre `--eu-alert`) | `destructive-foreground` | `#FFFFFF` | `#2A0E0B` | `#FFFFFF` | `#2A0E0B` |
| `--ak-on-alert` | — | = `--eu-alert-lift` | = `--eu-alert-lift` | = `--eu-alert-lift` | = `--eu-alert-lift` |
| `--ak-alert-text` (rojo como texto) | — | `#A8322A` | `#FF9A8F` | `#A8322A` | `#FFA196` |
| `--ak-alert-soft` | — | `#FBE9E6` | `#3D1F1C` | `#FBE6E3` | `#4A2826` |
| `--ak-statusbar` (franja iOS) | — | `#2F3B33` | = `--eu-bg` | `#4A3A3D` | = `--eu-bg` |
| `--eu-glow`, `--eu-alert-glow` | — | `none` | `none` | `none` | `none` |

- **Paletas de partida** (tweakcn, revisadas el 2026-12-20), ajustadas para AA: Salvia sale de **Sage Garden** (`primary` `#7C9082` → `#4E6B57`; el oscuro gris neutro se tiñe de salvia); Durazno sale de **Sunset Horizon** (el coral `#FF7E5F` baja a `#9C5643` en claro y a `#F2B79C` en oscuro). Sus tokens se **mapean** a `--eu-*`; no se copian como variables de shadcn.
- En los modos oscuros el rojo de alarma es claro (`#F28B82`) con texto oscuro encima: un rojo con texto blanco no llega a la vez a 4.5:1 y a 3:1 como borde sobre la superficie oscura.
- **Status Plate** (`--sy-*`): `frame` → `--eu-accent`; `frame-soft` y `grid` → `--eu-border-soft`; `ink` y `ref` → `--eu-ink`; `muted` → `--eu-muted`; `bg` → `--eu-surface`; `lock` y `drift` → `--ak-warn`; `out` → `--eu-alert`; `out-ink` → `--eu-alert-lift`; `mint` → `--eu-mint`; `band` → `--ak-ok-soft`; `band-edge` → `--eu-mint`.
- **Alert Flash** (`--af-*`): `ground` → `transparent`; `ink` → `--ak-alert-soft`; `field` y `word` → `--ak-alert-text`; `red` y `rule` → `--eu-alert`.
- **Controles nativos**: `accent-color: var(--eu-accent)` y `scrollbar-color: var(--eu-border) var(--eu-bg)` en `:root`, con el `color-scheme` del modo.
- Las variantes suaves son **valores fijos**, no `color-mix()` (exige iOS 16.2).

---

## 4. Temas

| Tema | Modos | Carácter |
|---|---|---|
| **Evangelion** (por defecto) | solo oscuro | ámbar sobre negro, halation, mayúsculas y tracking, radio 0, Alert Flash con 3 parpadeos |
| **Salvia** | Sistema · Claro · Oscuro | verde gris, Nunito, sin mayúsculas forzadas, esquinas redondeadas, sin halation ni parpadeos |
| **Durazno** | Sistema · Claro · Oscuro | crema y durazno arcilla (claro), ciruela (oscuro); misma forma que Salvia |

Salvia y Durazno tienen menos contraste que Evangelion (texto principal a 11–14:1 en lugar de 17:1, siempre ≥ AA). Evangelion **no cambia** con ellos: todo lo de los temas nuevos va bajo `:root[data-ak-theme="salvia"|"durazno"]`.

### Preferencia por dispositivo

- Dos claves en `localStorage`: **`ak-theme`** (`evangelion` | `salvia` | `durazno`; sin valor = Evangelion) y **`ak-scheme`** (`light` | `dark`; sin valor = Sistema). No se sincroniza entre dispositivos; el evento `storage` sincroniza pestañas.
- Si `localStorage` lanza (datos del sitio bloqueados), la preferencia vale solo para la sesión.
- Cambiar de tema conserva el modo elegido: con Evangelion `ak-scheme` se ignora, pero no se borra. Elegir el mismo modo que el sistema **no** borra el override.

### Aplicación

- **`THEME_BOOT_SCRIPT`** (exportado por `@app-kit/ui`): la app lo pone inline en `<head>`, antes de pintar, para que no haya parpadeo. En `try/catch`. Hace lo mismo que `applyTheme(prefs)`, que usan `setTheme`/`setScheme` (un test lo comprueba):
  - `data-ak-theme` en `<html>` (solo si no es Evangelion);
  - `<meta name="color-scheme">`: `dark` (Evangelion), `light`, `dark` o `light dark` (Sistema);
  - **`theme-color` por modo** con el `--eu-bg` del modo: Evangelion `#060405`, Salvia `#f8f7f4`/`#121614`, Durazno `#fff9f5`/`#2a2024`. Con Sistema van dos `<meta name="theme-color">` con `media="(prefers-color-scheme: light|dark)"`.
- **CSS en bloques** (ADR-044): `:root[data-ak-theme] { color-scheme: light dark }`, fijado por `:has(meta[name="color-scheme"][content="light"|"dark"])`. Tokens del claro por defecto; los del oscuro con `:has(meta[content="dark"])` o, con `content="light dark"`, dentro de `@media (prefers-color-scheme: dark)`. **Nada de `light-dark()`** (iOS 17.5); los bloques funcionan desde **iOS 15.4** (`:has()`).
- Cada bloque va en `:root[…]` (fondo de la página) **y** en `:root[…] .eu-shell[data-halation]` (EVA-UI redefine los tokens en `.eu-shell`): especificidad (0,4,0), sin `!important`. Las reglas de forma usan `[data-ak-theme][data-ak-theme]` para quedar por encima de los selectores (0,3,0) de EVA-UI y de la capa del kit.
- **Halation**: `AppShell` pone `data-halation="on"` solo con Evangelion; `off` y `text-shadow: none` en Salvia y Durazno.

### Franja bajo el notch (iOS)

La PWA usa `black-translucent` siempre (Evangelion la necesita), así que iOS pinta la hora y la batería **en blanco** sobre el contenido. En los modos claros no se leerían:

- la cabecera, `sticky` y con `padding-top: env(safe-area-inset-top)`, pinta esa zona con `background: linear-gradient(var(--ak-statusbar) 0 env(safe-area-inset-top, 0px), var(--eu-surface) 0)`;
- `--ak-statusbar`: Salvia claro `#2F3B33` (blanco encima 11.7:1), Durazno claro `#4A3A3D` (10.7:1); en los oscuros = `--eu-bg` y no se nota; en Evangelion no existe;
- se prueba en un iPhone real con la PWA instalada: Chrome headless no muestra la barra.

### Tipografía

| | Evangelion | Salvia y Durazno |
|---|---|---|
| UI, rótulos, botones | Barlow Condensed 500/700 | Nunito variable |
| Números grandes (Stat Tile) | League Gothic | Nunito |
| Datos, horas, cantidades | Share Tech Mono | Nunito con `tabular-nums` |

- Los temas nuevos redefinen `--eva-telop`, `--eva-display`, `--eva-mono` y `--eva-wide` como `"Nunito Variable", "Nunito", ui-rounded, system-ui, sans-serif`, más `font-family: var(--eva-telop)` y `font-variant-numeric: tabular-nums` en `.eu-shell`.
- Nunito no se descarga con Evangelion: los `@font-face` solo bajan cuando una regla la usa.
- Pesos en Salvia y Durazno: títulos 800 (cabecera 22, secciones 17), botones y plates 700, rótulos de campo 600, texto 400–500 a 14–15 con `line-height` 1.45.

### Forma

| Qué | Evangelion | Salvia y Durazno |
|---|---|---|
| Mayúsculas y tracking | rótulos, botones y tabs en mayúsculas con `letter-spacing` | ninguno (`text-transform: none`, `letter-spacing: normal`) |
| Radio | 0 | tarjetas, Alert, Stat Tile, Dialog y Toast **14**; Button, campos, Select, Segmented Control y filas de radio/check **12**; segmento activo 9; Status Plate y Badge **pastilla** (999) |
| Bordes | 1.5–2 px ámbar | tarjetas 1 px `--eu-border-soft`; campos 1 px `--eu-border`; Button y Segmented Control 1.5 px |
| Status Plate | marco 2 px del color del estado | pastilla: `ok` `--ak-ok-soft` + `--eu-mint`; `warn` `--ak-warn-soft` + `--ak-warn`; `neutral` `--eu-surface-2` + `--eu-muted`; `alert` relleno `--eu-alert` + `--eu-alert-lift` |
| Button primario | ámbar con glow | `--eu-accent` sólido con `--eu-accent-ink`, sin sombra |
| Alert Flash | franja de 72, 3 parpadeos y fija | franja fija de 56, banda `--ak-alert-soft`, borde 1.5 px `--eu-alert`, palabra `--ak-alert-text` 800 26 precedida de «⚠», **sin parpadeo** |
| Alert `emergency` | franjas de peligro | fondo `--ak-alert-soft`, borde 1 px `--eu-alert`, riel sólido, título `--ak-alert-text` 800 15 |
| Cabecera | fondo `--eu-bg`, título en acento | fondo `--eu-surface`, borde inferior 1 px `--eu-border-soft`, título `--eu-ink` 800 22 |
| Barra inferior | borde superior 2 px `--eu-accent`; la actual, ámbar con `--eu-accent-ink` | borde 1 px `--eu-border-soft`; pestañas `--eu-muted` 600 13; la actual, pastilla `--ak-accent-soft` con texto `--eu-accent` 800 |
| Gráficos | rejilla de monitor, glow | tarjeta `--eu-surface` radio 14, rejilla `--eu-border-soft`, 1.ª serie `--eu-accent`, 2.ª `--eu-blue`, límite punteado `--eu-alert`; «Aviso» y «Alarma» como pastillas fijas |
| Switch | el de EVA-UI | pastilla 46 × 28: apagado riel `--eu-surface` y perilla `--eu-muted`; encendido riel `--eu-accent` y perilla `--eu-accent-ink` |
| Progress y Meter | el de EVA-UI | riel de 8 px redondeado `--eu-surface-2`; la carga en `--eu-accent` |

En `forced-colors` ningún estado depende del fondo: la pestaña actual va subrayada y con borde `CanvasText`, y las plates llevan borde.

---

## 5. Componentes

### Del kit (API pública de `@app-kit/ui`)

| Componente | Qué hace | Cuándo |
|---|---|---|
| **`AppShell`** (`appName`, `demo?`) | `EvaShell` (fuentes, hojas, tokens en `.eu-shell`) + `ToastProvider`. Halation solo en Evangelion. `appName` va en el título del documento | una vez, en la raíz |
| **`Layout`** (`nav: NavItem[]`) | barra inferior fija (`<nav aria-label="Principal">` con enlaces `eu-tab`) + el contenido. Al navegar hacia adelante, el foco va al título de la pantalla nueva y el scroll sube; atrás y la carga inicial no mueven nada | envuelve las rutas |
| **`NavItem`** `{to, label, match?}` | un destino de la barra. `match`: prefijos de ruta que pertenecen a la sección (por defecto, `[to]`) | máx. 5 destinos |
| **`sectionOf(nav, pathname)`** | el `NavItem` cuya sección contiene la ruta (`pathname === m` o empieza por `m/`). La barra marca `aria-current="page"` en la pantalla misma y `"true"` en la sección madre de una subpantalla | lo usa `Layout`; la app, si necesita saber la sección |
| **`Screen`** | cabecera (`h1` con `title`, «‹ Volver» si hay `back`, `aside` a la derecha) + `<main>` con los estados comunes: `loading`, `error` + `onRetry`, `hasData` (con datos previos se siguen viendo bajo el Progress o la Alert), `busy` (`aria-busy` cuando la pantalla maneja su carga con `Body`). Título del documento `Pantalla · <appName>`. Con `AppShell demo`, `?estado=carga|error` fuerza esos estados | toda pantalla |
| **`Body`** | los mismos estados de carga y error para una parte de la pantalla | secciones que cargan por separado |
| **`Loading`** | Progress indeterminado «Cargando…» + 2–3 tarjetas esqueleto | lo usa `Screen`/`Body`; carga propia |
| **`LoadError`** | Alert `emergency` «No se pudo cargar <pantalla>» + frase + `<details>` con el error crudo + Button «Reintentar» | lo usa `Screen`/`Body` |
| **`Empty`** | una frase y la acción que llena la lista | toda lista sin datos |
| **`Alert`** | la Alert de EVA-UI (`emergency`, default, `nominal`) con `role="alert"` solo al aparecer | errores al guardar, avisos, confirmaciones fijas |
| **`Sheet`** | Dialog como hoja desde abajo (ancho completo, alto máx. 90 dvh), con «Cancelar» y la acción primaria **abajo** | formularios cortos, elegir entre opciones |
| **`ConfirmSheet`** | Alert Dialog como hoja: pregunta, consecuencia y Button `emergency` | toda acción destructiva o que descarta cambios |
| **`ToastProvider` / `useToast`** | `toast({message, variant?, action?})`: 8 s, máx. 2 apilados, «Deshacer» opcional, pausa mientras el foco está dentro. Región fija `role="status"` sobre la barra inferior, sin taparla | tras guardar o completar una acción reversible |
| **`ThemeSection`** | la sección «Temas» de Ajustes (§6) | una vez, en la pantalla de ajustes de la app |
| **`DecimalField`** | `<input type="text" inputMode="decimal">` con `<label>`, en es-CO (coma decimal, punto de miles). **Nunca `type="number"`** | cantidades con decimales |
| **`parseDecimal` / `formatDecimal`** | texto es-CO ⇄ número (`"1.234,5"` ⇄ `1234.5`). `parseDecimal(texto, {signed?, grouping?})` devuelve `null` si el campo está vacío y **`NaN`** si no es un número (valida con `Number.isNaN`); los puntos de miles y el signo solo se aceptan con `grouping` y `signed`. Con `grouping`, un punto que no separa grupos de 3 cifras («1.20») es `NaN`. `toDecimalText(n)` da el valor inicial del campo («18,5») | con `DecimalField` y al mostrar cantidades |
| **`useThemePrefs`, `setTheme`, `setScheme`, `useSystemDark`, `THEMES`, `THEME_INFO`** | preferencias de tema (§4): leerlas en vivo, cambiarlas, saber si el sistema está en oscuro; la lista de temas y su nombre y muestra | `ThemeSection`; la app solo si hace algo propio |
| **`THEME_BOOT_SCRIPT`** | el script inline de §4 | en `index.html` |
| **`applyTheme`, `getThemePrefs`, `THEME_BG`, `THEME_KEY`, `SCHEME_KEY`** | aplicar unas preferencias a un `document`, leer las actuales, el `theme-color` de cada modo y las claves de `localStorage` (`ak-theme`, `ak-scheme`) | tests y casos especiales |
| **`TITLE_ID`, `useAppConfig`/`AppConfigContext`, `TOAST_DURATION_MS`** | id del `<h1>` de cada pantalla (`ak-title`, recibe el foco al navegar), la config de `AppShell` (`appName`, `demo`) y la duración de un toast | piezas propias de la app que necesiten lo mismo |

### De EVA-UI (re-exportados)

| Pieza | Cuándo |
|---|---|
| **`EvaShell`** | lo monta `AppShell`; no se usa directo |
| **`EvaStatusPlate`** | estado de un elemento: `ok`, `neutral`, `warn`, `alert`. Siempre con `label` en español (sus defaults `NOMINAL`/`ALERT` no se usan); en listas, `live={false}` (el cambio lo anuncia el Toast). P. ej. «Listo» `ok`, «En espera» `neutral`, «Revisar» `warn`, «Vencido» `alert` |
| **`EvaStatTile`** | una cifra resumen con `label`, `value`, `unit`, `caption`; tono `alert` si la cifra es una alarma |
| **`EvaMeter`** | un valor dentro de un rango con umbrales (`low`, `high`, `optimum`, como el `<meter>` HTML): rojo, ámbar o verde; con `showValue` y `formatValue` en español |
| **`EvaLevelBars`** | varios niveles comparados |
| **`EvaProgress`** | carga: indeterminado (sin `value`) con «Cargando…»; o avance de una tarea con `value` |
| **`EvaAlertFlash`** | alarma que debe verse primero, en franja `.ak-af-strip` (`variant="danger" contained rate={1} jp="" tag=""`), con la palabra en español escrita normal. **Siempre** con una Alert de texto al lado; la franja va `aria-hidden` |
| **`EvaLineChart`**, **`EvaAreaChart`**, **`EvaBarChart`** | series en el tiempo (línea o área) o por categoría (barras). Siempre con `title` en español, sin `titleJp`, con `alarm={["Aviso", "Alarma"]}` si hay `limit`, y con «Ver como tabla» |

Primitivos de `@ui-sdk/react` con las clases `eu-*` (markup de la página de docs de cada uno en ff.bio):

| Primitivo | Cuándo |
|---|---|
| **Button** | primaria `data-variant="primary"` (una por vista: «Guardar», «Agregar»), secundaria default («Cancelar»), destructiva `emergency` («Borrar») |
| **Dialog** / **Alert Dialog** | a través de `Sheet` / `ConfirmSheet` |
| **Segmented Control** | elegir 1 de 2–4 opciones excluyentes y cortas (filtros, periodo, modo) |
| **Radio Group** | 1 de varias opciones con texto largo o con muestra |
| **Toggle Group** | filtro múltiple (chips) |
| **Checkbox** | sí/no dentro de un formulario que se guarda |
| **Switch** | sí/no que se aplica al instante |
| **Tabs** | paneles dentro de una pantalla (no la navegación: la barra son enlaces `eu-tab`) |
| **Select** | 1 de muchas opciones |
| **Input & Textarea** | texto; `<label>` visible siempre. Fecha y hora con `<input type="date|time|datetime-local">` nativo con `eu-input` (abre el selector del sistema); decimales con `DecimalField` |
| **Badge** | etiqueta de un dato (tipo, categoría). No es un estado: no reemplaza a Status Plate |
| **Toast** | a través de `useToast` |

### Asignación base

- **Estado** → Status Plate con su palabra; **alarma** → Alert Flash + Alert `emergency`; **resumen** → Stat Tile; **rango** → Meter; **serie** → gráfico.
- **Lista** → `.ak-card` por elemento; lista de enlaces → `.ak-card` de 56 de alto.
- **Error de carga** → `LoadError`; **error al guardar** → `Alert` `emergency` sobre el botón de la acción (el formulario conserva lo escrito).
- **Confirmación destructiva** → `ConfirmSheet`; **confirmación reversible** → Toast con «Deshacer».

---

## 6. Estructura de pantalla y estados

Mobile-first, a **390 × 844** (iPhone, PWA standalone). Ancho útil 358 (16 de margen). Convención: lo que va en MAYÚSCULAS lo pone el CSS de Evangelion con `text-transform`; en el código va en minúscula normal (en Salvia y Durazno se ve tal cual). Los ejemplos son de una app ficticia con cuatro destinos.

### Shell

```
┌──────────────────────────────────────┐ ← safe-area-inset-top (franja --ak-statusbar en claro)
│ INICIO                     [aside]   │ cabecera 56: h1 (telop 700) + aside (muted)
├──────────────────────────────────────┤
│                                      │
│   contenido (scroll)                 │ <main class="ak-main">
│   padding-bottom: 64 + safe-area     │
│                                      │
│                                      │
│ ┌──────────────────────────────────┐ │ ← Toast (máx. 2), sobre la barra
│ │ Guardado.             [DESHACER] │ │
│ └──────────────────────────────────┘ │
├══════════════════════════════════════┤ ← borde 2 px accent (Evangelion)
│ [INICIO]  REGISTROS  RESUMEN  AJUSTES│ barra inferior fija 64 (+ safe-area-inset-bottom)
└──────────────────────────────────────┘   hasta 5 destinos, ≥ 72 de ancho cada uno
```

- Subpantalla: «‹ Volver» (Button, 44 × 44) a la izquierda del título; vuelve en el historial, o a `back` si se entró directo. La barra mantiene la sección madre marcada (`aria-current="true"`).
- Las hojas (`Sheet`, `ConfirmSheet`) salen desde abajo con las acciones al alcance del pulgar:

```
├──────────────────────────────────────┤
│ ░░░░░░░░ (fondo atenuado) ░░░░░░░░░░ │
│ ┌──────────────────────────────────┐ │
│ │ ¿BORRAR EL REGISTRO?             │ │ ConfirmSheet (Alert Dialog)
│ │ No se puede deshacer.            │ │
│ │ [  CANCELAR  ] [    BORRAR     ] │ │ default + emergency, 48
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

### Estados comunes

Cada pantalla tiene los tres. Cabecera y barra no cambian; cambia el contenido.

```
CARGA                                  ERROR
┌──────────────────────────────────────┐ ┌──────────────────────────────────────┐
│ REGISTROS                            │ │ REGISTROS                            │
├──────────────────────────────────────┤ ├──────────────────────────────────────┤
│ CARGANDO…                            │ │ ┌──────────────────────────────────┐ │
│ ▓▓▓▓▓▓░░░░░░░░░░░░░░░░░░░░░░░░░░░░░ │ │ │▌NO SE PUDO CARGAR REGISTROS      │ │ Alert emergency
│                                      │ │ │▌Sin conexión con el servidor.    │ │ (role="alert")
│ ┌──────────────────────────────────┐ │ │ │▌Detalle ▸                        │ │ <details> con el error
│ │ ░░░░░░░░░░░                      │ │ │ └──────────────────────────────────┘ │
│ │ ░░░░░░░░░░░░░░░░░░░              │ │ │ [        REINTENTAR             ]   │ Button primary 48
│ └──────────────────────────────────┘ │ │                                      │
│ ┌──────────────────────────────────┐ │ │                                      │
│ │ ░░░░░░░░░░░                      │ │ │                                      │
│ └──────────────────────────────────┘ │ │                                      │
├══════════════════════════════════════┤ ├══════════════════════════════════════┤
│ INICIO [REGISTROS] RESUMEN AJUSTES   │ │ INICIO [REGISTROS] RESUMEN AJUSTES   │
└──────────────────────────────────────┘ └──────────────────────────────────────┘

VACÍO
┌──────────────────────────────────────┐
│ REGISTROS                            │
├──────────────────────────────────────┤
│                                      │
│ Todavía no hay registros.            │ Empty: una frase (muted)
│ [         + AGREGAR EL PRIMERO     ] │ y la acción que la llena (primary)
│                                      │
│                                      │
├══════════════════════════════════════┤
│ INICIO [REGISTROS] RESUMEN AJUSTES   │
└──────────────────────────────────────┘
```

- **Carga**: Progress indeterminado «Cargando…» (`aria-busy="true"` en `<main>`) + 2–3 tarjetas esqueleto (`--eu-surface-2`, sin animación) con la forma de las reales, para que nada salte. Con datos previos (refetch), se ven esos y solo aparece el Progress.
- **Error**: Alert `emergency` «No se pudo cargar <pantalla>», una frase de qué pasó, el error crudo plegado en `<details>` y «Reintentar». Con datos previos, se conservan bajo la Alert. Un 401/403 de Access no es este error: se recarga la página para que Access pida el login.
- **Error al guardar**: Alert `emergency` sobre el botón de la acción; el formulario conserva lo escrito y el botón vuelve a estar activo.
- **Vacío**: lo define cada app en su `docs/design.md`, siempre con una frase y la acción que lo llena.

### Sección Temas (`ThemeSection`)

Va en la pantalla de ajustes de la app como `.ak-section` «Temas». Evangelion elegido:

```
┌──────────────────────────────────────┐
│ AJUSTES                              │
├──────────────────────────────────────┤
│ …secciones de la app…                │
│ TEMAS                                │ .ak-section
│ TEMA                                 │ <fieldset> + <legend>
│ ┌──────────────────────────────────┐ │
│ │ (•) Evangelion          [▮▮▮▮]   │ │ Radio Group: .ak-theme-card de 56,
│ ├──────────────────────────────────┤ │ muestra de 4 franjas 14 × 28 (aria-hidden)
│ │ ( ) Salvia              [▮▮▮▮]   │ │
│ ├──────────────────────────────────┤ │
│ │ ( ) Durazno             [▮▮▮▮]   │ │
│ └──────────────────────────────────┘ │
│ Evangelion es solo oscuro.           │ texto muted en lugar de Modo
│ …secciones de la app…                │
├══════════════════════════════════════┤
│ INICIO  REGISTROS  RESUMEN [AJUSTES] │
└──────────────────────────────────────┘
```

Salvia elegido, modo Sistema (sin mayúsculas, esquinas redondeadas):

```
┌──────────────────────────────────────┐ ← franja --ak-statusbar (#2F3B33) en claro
│ Ajustes                              │
├──────────────────────────────────────┤
│ …secciones de la app…                │
│ Temas                                │
│ Tema                                 │
│ ╭──────────────────────────────────╮ │
│ │ ( ) Evangelion          [▮▮▮▮]   │ │
│ ├──────────────────────────────────┤ │
│ │ (•) Salvia              [▮▮▮▮]   │ │ borde --eu-accent en la elegida
│ ├──────────────────────────────────┤ │
│ │ ( ) Durazno             [▮▮▮▮]   │ │
│ ╰──────────────────────────────────╯ │
│ Modo                                 │ etiqueta visible
│ ╭──────────┬──────────┬──────────╮   │
│ │•Sistema  │  Claro   │  Oscuro  │   │ Segmented Control .ak-seg-full, 44
│ ╰──────────┴──────────┴──────────╯   │
│ Ahora: claro, como el teléfono.      │ solo con Sistema (muted, en vivo)
│ …secciones de la app…                │
├──────────────────────────────────────┤
│  Inicio  Registros  Resumen (Ajustes)│ actual: pastilla --ak-accent-soft, 800
└──────────────────────────────────────┘
```

- **Tema**: `<fieldset>` con `<legend>` «Tema» y un Radio Group de tres tarjetas: el radio, el nombre (el texto accesible) y la muestra (fondo claro, acento suave, acento y fondo oscuro del tema; en Evangelion, fondo, ámbar, mint y rojo). Teclado: flechas dentro del grupo, Tab sale.
- **Modo**: solo con Salvia o Durazno. Con «Sistema», debajo, «Ahora: claro, como el teléfono.» u «Ahora: oscuro, como el teléfono.», que se actualiza con `prefers-color-scheme`. Con Evangelion, el control no se renderiza y va «Evangelion es solo oscuro.».
- El cambio se aplica **al instante**, sin «Guardar» y sin Toast: el cambio de toda la pantalla ya es la confirmación.

---

## 7. Reglas

1. **Idioma**: todo el texto visible en español, incluidos los `label` de las piezas EVA (sus defaults `STANDBY`, `NOMINAL`, `ALERT`, `DANGER`, `CAUTION` no se usan). Sin japonés: nunca `labelJp`, `titleJp` ni `jp` (en Alert Flash, `jp=""`). Sin marcas de la serie (logos, personajes, imágenes): solo el lenguaje visual de la librería MIT.
2. **Mayúsculas** (solo Evangelion): las pone el CSS en rótulos, botones y tabs. Los datos y lo que escribe el usuario **nunca** van en mayúsculas.
3. **Contraste WCAG AA**: texto normal ≥ 4.5:1; texto grande (≥ 18.66 px en negrita o ≥ 24 px) y lo que no es texto (bordes de controles, rellenos de medidores, foco) ≥ 3:1. Se comprueba con `python3 docs/design/contrast.py` (§8), que sale con 1 si un par falla. En Evangelion `#E31C18` (`--eu-alert`) **nunca es texto**: el rojo como texto es `--ak-alert-text` y el texto sobre rojo, `--ak-on-alert`.
4. **El color nunca va solo**: cada estado lleva su palabra; la Alert Flash siempre va con texto.
5. **`prefers-reduced-motion: reduce`**: nada parpadea ni se desplaza. Las transiciones del kit van dentro de `@media (prefers-reduced-motion: no-preference)`; sin `scale` al presionar. Los cambios de color se conservan.
6. **Parpadeo finito**: Alert Flash con `rate={1}` (por debajo de 3 Hz, WCAG 2.3.1), **máx. 3 parpadeos y queda fija** (`animation-iteration-count: 3`; WCAG 2.2.2). Nada más parpadea. En Salvia y Durazno no parpadea.
7. **Táctil**: todo lo que se toca mide **≥ 44 × 44 px**; las acciones principales, 48. Entre objetivos, ≥ 8 px, salvo los segmentos contiguos de un control (barra, Segmented Control, Toggle Group). Las acciones principales van en la mitad inferior.
8. **Campos**: letra de **16 px** (si no, iOS hace zoom al enfocar), `<label>` visible y asociado, `inputmode` correcto y `autocomplete` explícito.
9. **Decimales es-CO**: coma decimal y punto de miles (`1.234,5`), con `DecimalField` + `parseDecimal`/`formatDecimal`. **Nunca `type="number"`**: con el navegador en otro idioma descarta la coma («18,5» → 185) o deja `value` vacío. Por defecto `parseDecimal` rechaza el punto de miles («6.400» es ambiguo); para montos, `{ grouping: true }`.
10. **Montos COP**: enteros, sin decimales, con `.` de miles (`formatDecimal(n, { maxFractionDigits: 0 })` → «1.250.000»); el símbolo (`$`) y la unidad los decide la app. La API los manda como enteros.
11. **Fechas y horas** en `America/Bogota` (UTC−5 fijo) y `es-CO`: horas en 24 h («08:00»), fechas cortas («sáb 19 dic»). Los instantes viajan en UTC ISO-8601.
12. **Foco visible** en todo lo interactivo (el `outline` de EVA-UI no se quita). Hojas y diálogos atrapan el foco y lo devuelven al botón que los abrió. Al navegar, el foco va al título.
13. **Anuncios**: Toast con `role="status"`; Alert de error y alarma con `role="alert"` al aparecer; Status Plate de listas con `live={false}`.
14. **Toasts**: 8 s (lo esencial, como «Deshacer», sigue disponible en la pantalla después: WCAG 2.2.1), pausa con el foco dentro, máx. 2, sobre la barra inferior sin taparla.
15. **Confirmación destructiva** siempre con `ConfirmSheet` (Button `emergency`); lo reversible, con Toast «Deshacer» en lugar de preguntar.
16. **Safe areas**: la cabecera respeta `env(safe-area-inset-top)` y la barra `env(safe-area-inset-bottom)`, con `viewport-fit=cover`.
17. **Halation** solo en Evangelion y solo donde EVA-UI ya la pone (botón primario, plates de alarma, foco). Sin sombras ni degradados nuevos.
18. **modern-web-guidance**: cada issue de UI consulta `npx -y modern-web-guidance@latest search "<patrón>"` + `retrieve "<id>"` para los patrones que toca, antes de implementar.
19. **Capturas**: cada issue de UI adjunta capturas a 390 × 844 de lo que toca y de sus estados vacío, carga y error (`?estado=carga|error` con `AppShell demo`), en Evangelion y al menos un modo claro. Chrome headless **siempre con perfil temporal**: `--user-data-dir="$(mktemp -d)"`.

---

## 8. Contraste

[`design/contrast.py`](design/contrast.py) calcula los ratios WCAG 2.x de todos los pares que usa el kit. Desde la raíz del repo:

```sh
python3 docs/design/contrast.py; echo exit=$?
```

Imprime en Markdown la tabla de Evangelion y una por cada modo de Salvia y Durazno, marca `<-- FALLA` en el par que no llega y **sale con 1** si alguno falla. Los colores con alpha se componen sobre el fondo del par. Si cambias un token de §3, cambia también el script y vuelve a correrlo.

**Evangelion** (filas con «—»: valores originales de EVA-UI que el kit **no** usa):

| Par | Ratio | Mín. |
|---|---|---|
| `ink` `#F4E8DC` / `bg` `#060405` | 16.96 | 4.5 |
| `muted` (ink al 62 %) / `surface-2` | 6.55 | 4.5 |
| `accent` `#F08724` / `surface-2` | 7.67 | 4.5 |
| `alert-text` (`--ak-alert-text`) `#FF4A3D` / `surface-2` | 5.89 | 4.5 |
| `accent-ink` / `accent` (Button primario) | 7.98 | 4.5 |
| `on-alert` (`--ak-on-alert`) `#FFFFFF` / `alert` `#E31C18` | 4.72 | 4.5 |
| `af-field` / `af-ink` (palabra de Alert Flash, texto grande) | 4.12 | 3 |
| `border-strong` (ámbar al 62 %) / `bg` | 3.53 | 3 |
| `sy-out-ink` `#3A0603` / `alert` | 3.68 | — |
| `alert-lift` `#4A0700` / `alert` | 3.36 | — |
| `alert` `#E31C18` como texto / `bg` | 4.33 | — |
| `border` ámbar al 50 % / `bg` | 2.66 | — |

**Salvia y Durazno** (44 pares por modo: texto sobre `bg`, `surface` y `surface-2`; Button primario; pestaña actual; las cuatro Status Plates; Alert Flash; franja de iOS; y como no texto, bordes, acento, ok, rojo, Switch y series de gráficos). Mínimos:

| Modo | Texto principal | Texto, el par más bajo | No texto, el más bajo |
|---|---|---|---|
| Salvia claro | 11.34 | 4.84 (`accent` / `accent-soft`) | 3.13 (`border` / `bg`) |
| Salvia oscuro | 13.58 | 5.63 (`accent` / `accent-soft`) | 3.89 (`border` / `surface`) |
| Durazno claro | 11.54 | 4.67 (`accent` / `accent-soft`) | 3.40 (`border` / `bg`) |
| Durazno oscuro | 12.64 | 6.22 (`alert-text` / `surface-2`) | 3.93 (`border` / `surface`) |

---

## 9. Qué no va en el kit

El kit no tiene dominio. Esto lo pone cada app en su código y en su `docs/design.md`:

- **Pantallas y rutas**: cuáles hay, la lista `nav` y sus textos, la pantalla de inicio, qué va en «Más».
- **Qué significa cada estado**: qué palabra lleva cada Status Plate y con qué tono, qué cuenta como alarma, los umbrales de cada Meter, qué series se grafican.
- **Formularios y entidades**: campos, validaciones, tipos y categorías (Badge), textos de vacío y de confirmación.
- **Wireframes** de cada pantalla y sus estados.
- **El contenido de Ajustes** fuera de la sección Temas (perfil, notificaciones push con `@app-kit/push`, pie con la cuenta y «Interfaz: EVA-UI (MIT)»).
- **Íconos, nombre y manifest** de la PWA; textos de la notificación push.
- **Colores o piezas propias**: si una app necesita algo que el kit no trae, lo define con su propio prefijo y su propia tabla de contraste; si es genérico, se propone aquí.
