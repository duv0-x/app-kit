# Evangelion UI (EVA-UI) — código de terceros

Estos archivos son **Evangelion UI** (https://www.ff.bio/ui/evangelion), instalados con la CLI de shadcn desde el registry `https://www.ff.bio/r/` el 2026-12-19 (sobre `@ui-sdk/react` y `@ui-sdk/core` `0.1.0-beta.24`) y traídos a app-kit desde la copia de ohmydog.

## Licencia

Del apartado «License» de la página de instalación (https://www.ff.bio/ui/evangelion/docs/installation):

> Evangelion UI is released under the **MIT License**. You can copy, modify, and use these components freely in personal, open-source, and commercial projects.

Los comentarios `License: MIT` de cada archivo se conservan. `@ui-sdk/*` es Apache-2.0 y se instala como dependencia.

## Cambios de app-kit

- **No se editan** estos archivos, salvo lo que sigue. Los ajustes (contraste, tamaño táctil, Alert Flash finito, temas) viven en `../styles/kit.css` y `../styles/themes.css`.
- Se quitaron los `import "./styles/…css"` de los `.tsx`: el CSS lo junta `../styles/index.css`, que la app importa como `@app-kit/ui/styles.css`. Así el JS del paquete no depende de un bundler que entienda CSS.
- `fonts.ts` (el original usa `next/font/google`) solo exporta la clase `eva-fonts`; las fuentes (Barlow Condensed, League Gothic, Share Tech Mono, SIL OFL) llegan de Fontsource vía `styles/fonts.css`.
- Se quitaron `post-sync.ts` y `sfx.ts`, que ningún componente usa.
