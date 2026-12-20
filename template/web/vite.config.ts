import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { THEME_BOOT_SCRIPT } from "@app-kit/ui/theme";

// `npm run dev` in web/ proxies the API to `wrangler dev` (port 8787).
// `<!--theme-boot-->` in index.html becomes the inline script that applies the theme before the
// first paint (@app-kit/ui, docs/design.md § Temas of app-kit).
// The service worker (src/sw.ts) is a second entry, emitted as dist/sw.js without a hash: it must
// live at /sw.js to get the "/" scope.
export default defineConfig({
  plugins: [
    react(),
    {
      name: "theme-boot",
      transformIndexHtml: (html) => html.replace("<!--theme-boot-->", `<script>${THEME_BOOT_SCRIPT}</script>`),
    },
  ],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: { proxy: { "/api": "http://localhost:8787" } },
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
});
