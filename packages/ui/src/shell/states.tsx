import type { ReactNode } from "react";
import { Link } from "react-router";
import { Button } from "@ui-sdk/react/button";
import { EvaProgress } from "../evangelion/progress";

/** Carga: Progress indeterminado + tarjetas esqueleto sin animación. */
export function Loading({ cards = 2 }: { cards?: number }) {
  return (
    <>
      <EvaProgress indeterminate label="Cargando…" size="sm" />
      {Array.from({ length: cards }, (_, i) => (
        <div key={i} className="ak-card ak-skeleton" aria-hidden="true">
          <span />
          <span />
        </div>
      ))}
    </>
  );
}

/** Alert de EVA-UI (markup de su página de docs). `emergency` lleva la franja de peligro. */
export function Alert({
  title,
  children,
  variant,
  role,
}: {
  title: ReactNode;
  children?: ReactNode;
  variant?: "emergency" | "nominal";
  role?: "alert" | "status";
}) {
  return (
    <div className="eu-alert" data-variant={variant} role={role}>
      <div className={variant === "emergency" ? "eu-alert-hazard" : "eu-alert-rail"} aria-hidden="true" />
      <div className="eu-alert-body">
        <div className="eu-alert-head">
          <span className="eu-alert-title">{title}</span>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Error de carga: Alert emergency, el error crudo plegado y «Reintentar». `status === 0` = sin conexión. */
export function LoadError({
  screen,
  title,
  error,
  onRetry,
}: {
  screen: string;
  title?: string;
  error: Error;
  onRetry: () => void;
}) {
  const offline = "status" in error && error.status === 0;
  return (
    <>
      <Alert variant="emergency" role="alert" title={title ?? `No se pudo cargar ${screen}`}>
        <p className="eu-alert-desc">
          {offline ? "Sin conexión con el servidor." : "El servidor respondió con un error."}
        </p>
        <details className="ak-details">
          <summary>Detalle</summary>
          <pre>{error.message}</pre>
        </details>
      </Alert>
      <Button className="eu-btn ak-btn-block" data-variant="primary" onClick={onRetry}>
        Reintentar
      </Button>
    </>
  );
}

/** Vacío: una frase y, si la hay, la acción que lo llena. */
export function Empty({ text, action }: { text: string; action?: { label: string; to: string; primary?: boolean } }) {
  return (
    <div className="ak-empty">
      <p>{text}</p>
      {action ? (
        <Link className="eu-btn ak-btn-block" data-variant={action.primary === false ? undefined : "primary"} to={action.to}>
          {action.label}
        </Link>
      ) : null}
    </div>
  );
}
