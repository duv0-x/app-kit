import { createContext, useContext } from "react";

/** Lo que la app le dice al kit: su nombre (título del documento) y si está en desarrollo. */
export interface AppConfig {
  /** Nombre de la app: `Pantalla · <appName>` en el título del documento. */
  appName: string;
  /** Solo en desarrollo (`import.meta.env.DEV`): `?estado=carga|error` fuerza los estados comunes para las capturas. */
  demo: boolean;
}

export const AppConfigContext = createContext<AppConfig>({ appName: "", demo: false });

export function useAppConfig(): AppConfig {
  return useContext(AppConfigContext);
}
