import { useEffect, type ReactNode } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import { Button } from "@ui-sdk/react/button";
import { EvaProgress } from "../evangelion/progress";
import { useAppConfig } from "../config";
import { TITLE_ID } from "./Layout";
import { Loading, LoadError } from "./states";

/**
 * Cabecera + <main> de una pantalla (docs/design.md § Estructura común).
 * `back`: muestra «‹ Volver». Vuelve a la pantalla anterior del historial; si se entró directo a
 * esta URL, a `back`.
 * `loading`/`error`: los estados comunes de carga y error. Con `hasData` (un refetch), los datos
 * anteriores se siguen viendo: bajo el Progress al cargar y bajo la Alert si falla.
 */
export function Screen({
  title,
  label = title,
  back,
  onBack,
  aside,
  loading,
  error,
  onRetry,
  hasData = false,
  busy = false,
  children,
}: {
  title: string;
  /** Nombre de la pantalla en «No se pudo cargar …» y en el título del documento. */
  label?: string;
  back?: string;
  /** Reemplaza la navegación de «‹ Volver» (p. ej. para confirmar antes de descartar cambios). */
  onBack?: () => void;
  /** A la derecha del título (p. ej. un dato corto de la app). */
  aside?: ReactNode;
  loading?: boolean;
  error?: Error;
  onRetry?: () => void;
  hasData?: boolean;
  /** `aria-busy` del `<main>` cuando la pantalla maneja su propia carga con `<Body>`. */
  busy?: boolean;
  children?: ReactNode;
}) {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const { appName, demo } = useAppConfig();

  useEffect(() => {
    document.title = label && appName ? `${label} · ${appName}` : label || appName;
  }, [label, appName]);

  // Solo con <AppShell demo>: ?estado=carga|error muestra los estados comunes para las capturas.
  const forced = demo ? params.get("estado") : null;
  const isLoading = loading || forced === "carga";
  const shownError = error ?? (forced === "error" ? new Error("TypeError: Failed to fetch") : undefined);

  return (
    <>
      <header className="ak-header">
        {back ? (
          <Button
            className="eu-btn ak-back"
            onClick={() => (onBack ? onBack() : location.key !== "default" ? navigate(-1) : navigate(back))}
          >
            <span aria-hidden="true">‹</span> Volver
          </Button>
        ) : null}
        <h1 id={TITLE_ID} tabIndex={-1}>
          {title}
        </h1>
        {aside ? <span className="ak-header-aside">{aside}</span> : null}
      </header>
      <main className="ak-main" aria-busy={isLoading || busy || undefined}>
        <Body screen={label.toLowerCase()} loading={isLoading} error={shownError} onRetry={onRetry} hasData={hasData}>
          {children}
        </Body>
      </main>
    </>
  );
}

/**
 * Estados comunes de carga y error para una parte de la pantalla (o toda, desde <Screen>).
 * Con `hasData`, los datos anteriores se ven bajo el Progress o bajo la Alert.
 */
export function Body({
  screen,
  loading,
  error,
  onRetry,
  hasData = false,
  skeletonCards,
  errorTitle,
  children,
}: {
  screen: string;
  loading?: boolean;
  error?: Error;
  onRetry?: () => void;
  hasData?: boolean;
  /** Tarjetas esqueleto de la carga inicial (por defecto, 2). */
  skeletonCards?: number;
  /** Título del error si no es «No se pudo cargar <screen>». */
  errorTitle?: string;
  children?: ReactNode;
}) {
  if (error)
    return (
      <>
        <LoadError screen={screen} title={errorTitle} error={error} onRetry={onRetry ?? (() => window.location.reload())} />
        {hasData ? children : null}
      </>
    );
  if (loading)
    return hasData ? (
      <>
        <EvaProgress indeterminate label="Cargando…" size="sm" />
        {children}
      </>
    ) : (
      <Loading cards={skeletonCards} />
    );
  return <>{children}</>;
}
