import { useSyncExternalStore } from "react";

// Temas por dispositivo (docs/design.md § Temas; ADR-044). THEME_BOOT_SCRIPT aplica lo mismo en un
// <script> inline antes de pintar; este módulo cambia la preferencia en vivo. Un test comprueba que
// los dos dan el mismo resultado: si cambias la lógica de `apply`, cambia también el script.

export type Theme = "evangelion" | "salvia" | "durazno";
/** `null` = Sistema (sin valor guardado). */
export type Scheme = "light" | "dark";
export interface ThemePrefs {
  theme: Theme;
  scheme: Scheme | null;
}

export const THEMES: readonly Theme[] = ["evangelion", "salvia", "durazno"];
export const THEME_KEY = "ak-theme";
export const SCHEME_KEY = "ak-scheme";

/** `--eu-bg` de cada modo: el `theme-color` de la barra del navegador. */
export const THEME_BG: Record<Theme, Record<Scheme, string>> = {
  evangelion: { light: "#060405", dark: "#060405" },
  salvia: { light: "#f8f7f4", dark: "#121614" },
  durazno: { light: "#fff9f5", dark: "#2a2024" },
};

/** Nombre y muestra de 4 franjas para el selector: fondo claro, acento suave, acento, fondo oscuro;
 *  Evangelion: fondo, ámbar, mint y rojo. */
export const THEME_INFO: Record<Theme, { name: string; swatch: readonly [string, string, string, string] }> = {
  evangelion: { name: "Evangelion", swatch: ["#060405", "#f08724", "#5ee39b", "#e31c18"] },
  salvia: { name: "Salvia", swatch: ["#f8f7f4", "#e3ebe3", "#4e6b57", "#121614"] },
  durazno: { name: "Durazno", swatch: ["#fff9f5", "#fce9df", "#9c5643", "#2a2024"] },
};

/**
 * Script para un `<script>` inline en el `<head>` de `index.html`, después de
 * `<meta name="color-scheme" content="dark">` y `<meta name="theme-color" content="#060405">`:
 * aplica el tema guardado antes de pintar (sin parpadeo). Sin valor guardado deja Evangelion.
 */
export const THEME_BOOT_SCRIPT = `try{(function(d){var t=localStorage.getItem(${JSON.stringify(THEME_KEY)}),s=localStorage.getItem(${JSON.stringify(SCHEME_KEY)});var bg=t==="salvia"?[${JSON.stringify(THEME_BG.salvia.light)},${JSON.stringify(THEME_BG.salvia.dark)}]:t==="durazno"?[${JSON.stringify(THEME_BG.durazno.light)},${JSON.stringify(THEME_BG.durazno.dark)}]:0;if(!bg)return;s=s==="light"||s==="dark"?s:"light dark";d.documentElement.dataset.akTheme=t;d.querySelector('meta[name="color-scheme"]').content=s;var m=d.querySelector('meta[name="theme-color"]');m.content=bg[s==="dark"?1:0];if(s==="light dark"){m.media="(prefers-color-scheme: light)";var n=m.cloneNode();n.content=bg[1];n.media="(prefers-color-scheme: dark)";m.after(n)}})(document)}catch(e){}`;

function asTheme(v: string | null): Theme {
  return THEMES.includes(v as Theme) ? (v as Theme) : "evangelion";
}
function asScheme(v: string | null): Scheme | null {
  return v === "light" || v === "dark" ? v : null;
}

/** `localStorage` puede lanzar (datos del sitio bloqueados): entonces se guarda solo en memoria. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Sin persistencia: el cambio vale para esta sesión.
  }
}

function readPrefs(): ThemePrefs {
  return { theme: asTheme(read(THEME_KEY)), scheme: asScheme(read(SCHEME_KEY)) };
}

const hasDom = typeof window !== "undefined" && typeof document !== "undefined";
let prefs: ThemePrefs = hasDom ? readPrefs() : { theme: "evangelion", scheme: null };
const listeners = new Set<() => void>();

export function getThemePrefs(): ThemePrefs {
  return prefs;
}

/** Pone `data-ak-theme`, `<meta name="color-scheme">` y `<meta name="theme-color">` (uno, o dos con `media` con «Sistema»). */
export function applyTheme(p: ThemePrefs, doc: Document = document): void {
  const root = doc.documentElement;
  if (p.theme === "evangelion") delete root.dataset.akTheme;
  else root.dataset.akTheme = p.theme;
  const cs = p.theme === "evangelion" ? "dark" : (p.scheme ?? "light dark");
  let meta = doc.querySelector<HTMLMetaElement>('meta[name="color-scheme"]');
  if (!meta) {
    meta = doc.createElement("meta");
    meta.name = "color-scheme";
    doc.head.append(meta);
  }
  meta.content = cs;
  for (const m of doc.querySelectorAll('meta[name="theme-color"]')) m.remove();
  const colors: [string, string | null][] =
    cs === "light dark"
      ? [
          [THEME_BG[p.theme].light, "(prefers-color-scheme: light)"],
          [THEME_BG[p.theme].dark, "(prefers-color-scheme: dark)"],
        ]
      : [[THEME_BG[p.theme][cs as Scheme], null]];
  // Mismo orden que THEME_BOOT_SCRIPT (claro, oscuro), detrás de color-scheme.
  let prev: Element = meta;
  for (const [color, media] of colors) {
    const m = doc.createElement("meta");
    m.name = "theme-color";
    m.content = color;
    if (media) m.media = media;
    prev.after(m);
    prev = m;
  }
}

function update(next: ThemePrefs): void {
  prefs = next;
  applyTheme(next);
  for (const l of listeners) l();
}

/** Cambia el tema; con Evangelion, `ak-scheme` se conserva (al volver a Salvia se recupera). */
export function setTheme(theme: Theme): void {
  write(THEME_KEY, theme === "evangelion" ? null : theme);
  update({ ...prefs, theme });
}

/** `null` = Sistema: borra el valor guardado. No se borra nunca por coincidir con el sistema. */
export function setScheme(scheme: Scheme | null): void {
  write(SCHEME_KEY, scheme);
  update({ ...prefs, scheme });
}

if (hasDom) {
  // Por si otra pestaña cambió el tema entre el script inline y la carga de este módulo.
  applyTheme(prefs);
  // Otras pestañas: el evento `storage` llega solo a las que no hicieron el cambio.
  window.addEventListener("storage", (e) => {
    if (e.key !== null && e.key !== THEME_KEY && e.key !== SCHEME_KEY) return;
    update(readPrefs());
  });
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useThemePrefs(): ThemePrefs {
  return useSyncExternalStore(subscribe, getThemePrefs, getThemePrefs);
}

const darkQuery = "(prefers-color-scheme: dark)";
function subscribeSystem(l: () => void): () => void {
  const mq = matchMedia(darkQuery);
  mq.addEventListener("change", l);
  return () => mq.removeEventListener("change", l);
}

/** El modo del sistema, en vivo (para «Ahora: oscuro, como el teléfono.»). */
export function useSystemDark(): boolean {
  return useSyncExternalStore(
    subscribeSystem,
    () => matchMedia(darkQuery).matches,
    () => false,
  );
}
