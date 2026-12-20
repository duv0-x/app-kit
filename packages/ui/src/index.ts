/**
 * @app-kit/ui: tokens, temas (Salvia, Durazno, Evangelion), shell PWA, sección «Temas» de Ajustes y
 * EVA-UI. El CSS se importa aparte: `import "@app-kit/ui/styles.css"`. Guía: docs/design.md.
 */

// Configuración y shell
export { AppConfigContext, useAppConfig, type AppConfig } from "./config";
export { AppShell } from "./shell/AppShell";
export { Layout, TITLE_ID } from "./shell/Layout";
export { sectionOf, type NavItem } from "./shell/nav";
export { Screen, Body } from "./shell/Screen";
export { Loading, LoadError, Empty, Alert } from "./shell/states";

// Componentes del kit
export { Sheet, ConfirmSheet } from "./ui/Sheet";
export { ToastProvider, useToast, TOAST_DURATION_MS, type ToastInput } from "./ui/Toast";
export { ThemeSection } from "./ui/ThemeSection";
export { DecimalField } from "./ui/DecimalField";
export { parseDecimal, formatDecimal, toDecimalText, type ParseDecimalOptions } from "./decimal";

// Temas
export {
  THEMES,
  THEME_INFO,
  THEME_BG,
  THEME_KEY,
  SCHEME_KEY,
  THEME_BOOT_SCRIPT,
  applyTheme,
  getThemePrefs,
  setTheme,
  setScheme,
  useThemePrefs,
  useSystemDark,
  type Theme,
  type Scheme,
  type ThemePrefs,
} from "./theme";

// EVA-UI (MIT, ver evangelion/README.md)
export { EvaShell } from "./evangelion/shell";
export * from "./evangelion/theme";
export * from "./evangelion/progress";
export * from "./evangelion/meter";
export * from "./evangelion/level-bars";
export * from "./evangelion/alert-flash";
export * from "./evangelion/area-chart";
export * from "./evangelion/bar-chart";
export * from "./evangelion/line-chart";
export * from "./evangelion/sync/stat-tile";
export * from "./evangelion/sync/status-plate";
