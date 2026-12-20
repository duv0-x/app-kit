import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { THEME_BOOT_SCRIPT } from "../src/theme";

// Demo del paquete: shell, estados y «Temas» en los tres temas (docs/design.md). Usa el código fuente,
// no dist/. `<!--theme-boot-->` se reemplaza por el script inline que aplica el tema antes de pintar,
// como lo hará el index.html de cada app.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  plugins: [
    react(),
    {
      name: "theme-boot",
      transformIndexHtml: (html) => html.replace("<!--theme-boot-->", `<script>${THEME_BOOT_SCRIPT}</script>`),
    },
  ],
  build: { outDir: "../dist-demo", emptyOutDir: true },
});
