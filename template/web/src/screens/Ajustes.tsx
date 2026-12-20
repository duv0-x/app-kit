import type { Me } from "@app-kit/api";
import { useApi } from "@app-kit/api/react";
import { Screen, ThemeSection } from "@app-kit/ui";
import { Notifications } from "@/screens/Notifications";

// Ajustes (docs/design.md of app-kit § Ajustes): the themes and the notifications of this device, and
// a footer with the account. The app adds its own sections above.
export function Ajustes() {
  // The email is a footer detail: if /api/me fails, the footer goes without it.
  const me = useApi<Me>("/api/me");
  return (
    <Screen title="Ajustes">
      <ThemeSection />
      <Notifications />
      <footer className="app-footer">
        {me.data ? `${me.data.email} · ` : null}Interfaz: EVA-UI (MIT)
      </footer>
    </Screen>
  );
}
