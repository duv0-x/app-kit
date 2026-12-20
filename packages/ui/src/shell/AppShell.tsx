import type { ReactNode } from "react";
import { EvaShell } from "../evangelion/shell";
import { AppConfigContext } from "../config";
import { useThemePrefs } from "../theme";
import { ToastProvider } from "../ui/Toast";

/**
 * Raíz de la app: EVA-UI (fuentes, tokens), el nombre de la app y los toasts.
 * Halation solo con Evangelion: Salvia y Durazno van sin glow; cambia en vivo con el tema.
 * El CSS lo importa la app: `import "@app-kit/ui/styles.css"`.
 */
export function AppShell({ appName, demo = false, children }: { appName: string; demo?: boolean; children: ReactNode }) {
  const { theme } = useThemePrefs();
  return (
    <AppConfigContext value={{ appName, demo }}>
      <EvaShell theme="original" postProcessing={theme === "evangelion"}>
        <ToastProvider>{children}</ToastProvider>
      </EvaShell>
    </AppConfigContext>
  );
}
