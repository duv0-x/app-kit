# Guía de app-kit

app-kit no se publica en crates.io ni en npm. Cada versión es un **tag `vX.Y.Z`** de este repo:

- los **crates** se consumen por `git` + `tag`;
- los **paquetes npm** se consumen por la URL del tarball adjunto al **GitHub Release** de ese tag.

El repo es público, así que ni `cargo` ni `npm` necesitan credenciales, tampoco en la CI de la app. Cada app fija su versión del kit y sube cuando quiere: un cambio en el kit no la toca hasta que ella actualiza.

## Usar el kit en una app

### Crates

En el `Cargo.toml` del Worker, todos los crates del kit con **el mismo tag**:

```toml
[dependencies]
kit-access = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
kit-api = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
kit-webpush = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
kit-push = { git = "https://github.com/duv0-x/app-kit", tag = "v0.1.0" }
```

Cargo clona el repo en ese tag y busca cada crate por su nombre dentro del workspace. El `Cargo.lock` de la app guarda el commit exacto.

### Paquetes npm

En el `package.json` de la web, la URL del tarball del Release:

```json
{
  "dependencies": {
    "@app-kit/ui": "https://github.com/duv0-x/app-kit/releases/download/v0.1.0/app-kit-ui-0.1.0.tgz",
    "@app-kit/push": "https://github.com/duv0-x/app-kit/releases/download/v0.1.0/app-kit-push-0.1.0.tgz",
    "@app-kit/api": "https://github.com/duv0-x/app-kit/releases/download/v0.1.0/app-kit-api-0.1.0.tgz"
  }
}
```

La forma es fija: `https://github.com/duv0-x/app-kit/releases/download/v<X.Y.Z>/app-kit-<paquete>-<X.Y.Z>.tgz`, donde `<paquete>` es el nombre sin el scope (`@app-kit/ui` → `ui`). El `package-lock.json` guarda el `integrity` del tarball, así que `npm ci` falla si alguien reemplaza el archivo del Release.

Se importan con su nombre de siempre: `import { … } from "@app-kit/ui"`.

### Subir de versión

1. Cambia el tag en **todas** las líneas de `Cargo.toml` y las URLs de `package.json` a la misma versión. Mezclar versiones del kit no está soportado.
2. `cargo update -p kit-access -p kit-api -p kit-webpush -p kit-push` y `npm install`.
3. Lee las notas del Release: en `0.x`, una versión menor puede romper la API.
4. Corre los checks de la app y commitea `Cargo.lock` y `package-lock.json`.

## Publicar una versión del kit

1. En `master`, con la CI en verde, decide la versión (semver; en `0.x`, un cambio incompatible sube la menor).
2. Crea y empuja el tag:

   ```bash
   git fetch origin
   git tag -a v0.1.0 origin/master -m "v0.1.0"
   git push origin v0.1.0
   ```

3. `release.yml` corre la CI completa y, si pasa:
   - pone la versión del tag en cada paquete (en el repo quedan en `0.0.0`: el tag es la única fuente de la versión);
   - compila y empaqueta con `npm pack` → `app-kit-<paquete>-X.Y.Z.tgz`;
   - crea el GitHub Release del tag con los tarballs adjuntos y notas generadas.

   Síguelo con `gh run watch` y comprueba los assets con `gh release view v0.1.0 --json assets --jq '.assets[].name'`.
4. Un tag con sufijo (`v0.2.0-rc.1`) sale como **prerelease**: sirve para probar una versión desde una app antes de la final.

Un tag no se mueve. Si un release salió mal, se publica el siguiente parche. Para borrar un tag de prueba con su Release: `gh release delete v0.0.1-rc.1 -R duv0-x/app-kit --cleanup-tag -y`.

### Dependencias entre paquetes del kit

Si un paquete llega a depender de otro (por ejemplo, `@app-kit/push` de `@app-kit/api`), esa dependencia tiene que apuntar al tarball del **mismo** tag, y `release.yml` deberá reescribirla al publicar (hoy no hace falta: ningún paquete depende de otro). Mientras tanto, prefiere `peerDependencies` y deja que la app instale los dos.
