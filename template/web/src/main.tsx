import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { AppShell } from "@app-kit/ui";
import { onNavigate, registerAndSync } from "@app-kit/push";
import "@app-kit/ui/styles.css";
import "@/app.css";
import { App } from "@/App";
import { push } from "@/push";

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <AppShell appName="__APP_NAME__" demo={import.meta.env.DEV}>
        <App />
      </AppShell>
    </StrictMode>,
  );

// Push: registers the service worker and re-syncs the subscription when the app opens (never asks
// for permission; that happens in Ajustes).
void registerAndSync(push);
// A tap on a notification while a window the SW does not control is open: go to its full URL.
onNavigate((url) => location.assign(url));
