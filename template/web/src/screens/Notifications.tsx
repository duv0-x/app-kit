import { useEffect, useId, useState } from "react";
import { useSearchParams } from "react-router";
import { Button } from "@ui-sdk/react/button";
import { disablePush, enablePush, pushState, type PushState } from "@app-kit/push";
import { Alert, EvaStatusPlate } from "@app-kit/ui";
import { push } from "@/push";

const PLATE: Record<PushState, { tone: "ok" | "neutral" | "alert" | "warn"; label: string }> = {
  on: { tone: "ok", label: "Activas" },
  off: { tone: "neutral", label: "Desactivadas" },
  blocked: { tone: "alert", label: "Bloqueadas" },
  install: { tone: "warn", label: "Instala la app" },
  unsupported: { tone: "neutral", label: "No disponibles" },
};

const STATES = Object.keys(PLATE) as PushState[];

/** «Notificaciones» of Ajustes: the push state of this device and the button to turn it on or off. */
export function Notifications() {
  const [params] = useSearchParams();
  // Only in development: ?notif=<state> forces the state for screenshots.
  const forced = import.meta.env.DEV ? (params.get("notif") as PushState | null) : null;
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ids = useId();

  useEffect(() => {
    let alive = true;
    const read = () =>
      pushState(push).then(
        (s) => {
          if (alive) setState(s);
        },
        () => {
          if (alive) setState("off");
        },
      );
    void read();
    // The permission can change outside the app (iOS Settings): read it again on return.
    const onVisible = () => {
      if (document.visibilityState === "visible") void read();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  const shown = forced && STATES.includes(forced) ? forced : state;

  function run(action: (o: typeof push) => Promise<PushState>) {
    setBusy(true);
    setError(null);
    // No await before the action: enablePush asks for the permission inside the gesture (iOS).
    action(push).then(
      (s) => {
        setState(s);
        setBusy(false);
      },
      (e: unknown) => {
        setError(e instanceof Error ? e.message : String(e));
        setBusy(false);
        void pushState(push).then(setState, () => undefined);
      },
    );
  }

  return (
    <section className="ak-section" aria-labelledby={`${ids}-title`}>
      <div className="app-notif-head">
        <h2 id={`${ids}-title`} className="ak-section-title">
          Notificaciones
        </h2>
        {shown ? <EvaStatusPlate tone={PLATE[shown].tone} label={PLATE[shown].label} /> : null}
      </div>
      {shown === "install" ? (
        <Alert title="Para recibir avisos en iPhone">
          <ol className="app-steps">
            <li>Abre __APP_NAME__ en Safari.</li>
            <li>Toca Compartir (□↑).</li>
            <li>«Agregar a pantalla de inicio».</li>
            <li>Abre la app desde el ícono y vuelve aquí.</li>
          </ol>
        </Alert>
      ) : null}
      {shown === "blocked" ? (
        <Alert title="Notificaciones bloqueadas">
          <p className="eu-alert-desc">
            Actívalas en Ajustes del iPhone › Notificaciones › __APP_NAME__ (o en los permisos del sitio del navegador) y
            vuelve aquí.
          </p>
        </Alert>
      ) : null}
      {shown === "unsupported" ? (
        <Alert title="Este navegador no recibe avisos">
          <p className="eu-alert-desc">Abre __APP_NAME__ en Safari (iPhone, iOS 16.4 o más) o en Chrome.</p>
        </Alert>
      ) : null}
      {error ? (
        <Alert variant="emergency" role="alert" title="No se pudo cambiar la suscripción">
          <p className="eu-alert-desc">{error}</p>
        </Alert>
      ) : null}
      {shown === "on" ? (
        <Button className="eu-btn ak-btn-block" disabled={busy} onClick={() => run(disablePush)}>
          {busy ? "Desactivando…" : "Desactivar en este dispositivo"}
        </Button>
      ) : shown === "unsupported" ? null : (
        <Button
          className="eu-btn ak-btn-block"
          data-variant="primary"
          disabled={busy || shown !== "off"}
          onClick={() => run(enablePush)}
        >
          {busy ? "Activando…" : "Activar notificaciones"}
        </Button>
      )}
    </section>
  );
}
