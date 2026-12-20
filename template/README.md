# __APP_NAME__

App web en https://__APP_DOMAIN__ (Cloudflare Workers + D1 + Access, PWA), generada con [app-kit](https://github.com/duv0-x/app-kit).

```bash
npm install
npm run build          # web/dist
npx wrangler dev       # Worker + assets en local (sin Access: /api/* responde 403)
```

Reglas del stack y configuración: [`CLAUDE.md`](CLAUDE.md).
