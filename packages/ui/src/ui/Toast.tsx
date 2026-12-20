import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { TITLE_ID } from "../shell/Layout";

/** Toast de EVA-UI (docs/design.md § Toasts): 8 s, máx. 2, con «Deshacer» opcional. */
export interface ToastInput {
  message: string;
  variant?: "emergency" | "mint";
  action?: { label: string; run: () => void };
}
interface ToastItem extends ToastInput {
  id: number;
}

export const TOAST_DURATION_MS = 8000;
const MAX = 2;

const ToastContext = createContext<(t: ToastInput) => void>(() => {});

/** `toast({message, action})` desde cualquier pantalla dentro de <ToastProvider> (lo pone <AppShell>). */
export function useToast() {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const next = useRef(0);
  const stack = useRef<HTMLDivElement>(null);

  const dismiss = useCallback((id: number) => {
    // Si el foco estaba en el toast que se va, pasa al otro toast o al título de la pantalla
    // (modern-web-guidance «persistent-toast-notifications»): no se pierde en <body>.
    const el = stack.current?.querySelector<HTMLElement>(`[data-toast-id="${id}"]`);
    if (el?.contains(document.activeElement)) {
      const other = stack.current?.querySelector<HTMLElement>(`[data-toast-id]:not([data-toast-id="${id}"]) button`);
      (other ?? document.getElementById(TITLE_ID))?.focus();
    }
    setItems((xs) => xs.filter((x) => x.id !== id));
  }, []);
  const push = useCallback((t: ToastInput) => {
    const id = ++next.current;
    // Al pasar de MAX sale el más viejo: si tenía el foco, va al título (el nuevo no lo roba).
    const oldest = stack.current?.querySelector<HTMLElement>("[data-toast-id]");
    if (oldest && stack.current && stack.current.querySelectorAll("[data-toast-id]").length >= MAX && oldest.contains(document.activeElement))
      document.getElementById(TITLE_ID)?.focus();
    setItems((xs) => [...xs, { ...t, id }].slice(-MAX));
  }, []);

  return (
    <ToastContext value={push}>
      {children}
      {/* Región fija y con nombre, presente desde la carga: así el lector de pantalla anuncia cada toast nuevo. */}
      <section className="ak-toasts" aria-label="Avisos">
        <div ref={stack} className="eu-toast-stack" role="status" aria-live="polite">
          {items.map((t) => (
            <Toast key={t.id} item={t} onDismiss={dismiss} />
          ))}
        </div>
      </section>
    </ToastContext>
  );
}

function Toast({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [paused, setPaused] = useState(false);

  // Se va a los 8 s, salvo mientras el foco esté dentro (modern-web-guidance «persistent-toast-notifications»).
  useEffect(() => {
    if (paused) return;
    const id = window.setTimeout(() => onDismiss(item.id), TOAST_DURATION_MS);
    return () => window.clearTimeout(id);
  }, [paused, item.id, onDismiss]);

  return (
    <div
      ref={ref}
      className="eu-toast"
      data-toast-id={item.id}
      data-variant={item.variant}
      onFocus={() => setPaused(true)}
      onBlur={(e) => {
        if (!ref.current?.contains(e.relatedTarget as Node | null)) setPaused(false);
      }}
    >
      <span className="eu-toast-msg">{item.message}</span>
      {item.action ? (
        <button
          type="button"
          className="eu-btn"
          onClick={() => {
            item.action?.run();
            onDismiss(item.id);
          }}
        >
          {item.action.label}
        </button>
      ) : null}
      <button type="button" className="eu-toast-x" aria-label="Cerrar aviso" onClick={() => onDismiss(item.id)}>
        ×
      </button>
    </div>
  );
}
