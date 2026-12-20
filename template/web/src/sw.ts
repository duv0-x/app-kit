import { installPushServiceWorker } from "@app-kit/push/sw";

// Push only: no cache, no fetch handler (the app is online-only). Do not import modules the page
// also uses: Rollup would split a shared chunk and dist/sw.js would get an `import`.
installPushServiceWorker({
  fallback: { title: "__APP_NAME__", body: "Toca para abrir.", url: "/", tag: "__APP_NAME__" },
  icon: "/icons/icon-192.png",
});
