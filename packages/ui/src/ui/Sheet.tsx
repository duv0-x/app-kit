import type { ReactNode } from "react";
import { Dialog, DialogBackdrop, DialogContent, DialogTitle, DialogDescription } from "@ui-sdk/react/dialog";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogClose,
} from "@ui-sdk/react/alert-dialog";
import { Button } from "@ui-sdk/react/button";

/**
 * Dialog de EVA-UI como hoja desde abajo (docs/design.md § Estructura común): ancho completo,
 * alto máx. 90 dvh, «Cancelar» y la acción primaria abajo. El foco lo atrapa y lo devuelve @ui-sdk.
 */
export function Sheet({
  open,
  onOpenChange,
  title,
  description,
  focusTitle = false,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: ReactNode;
  /** El foco inicial va al título y no a la primera opción (un toque accidental no cambia nada). */
  focusTitle?: boolean;
  children: ReactNode;
}) {
  return (
    <Dialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogBackdrop className="eu-dialog-backdrop" />
      <DialogContent className="eu-dialog ak-sheet" initialFocus={focusTitle ? ".eu-dialog-title" : undefined}>
        <div className="eu-dialog-inner">
          <DialogTitle className="eu-dialog-title" tabIndex={focusTitle ? -1 : undefined}>
            {title}
          </DialogTitle>
          {description ? <DialogDescription className="eu-dialog-desc">{description}</DialogDescription> : null}
          {children}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Alert Dialog de EVA-UI (confirmación destructiva) como hoja desde abajo. */
export function ConfirmSheet({
  open,
  onOpenChange,
  title,
  description,
  confirmLabel,
  cancelLabel = "Cancelar",
  busy,
  error,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  /** La acción segura, que recibe el foco inicial. */
  cancelLabel?: string;
  busy?: boolean;
  error?: ReactNode;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => onOpenChange(o)}>
      <AlertDialogBackdrop className="eu-dialog-backdrop" />
      <AlertDialogContent className="eu-dialog ak-sheet" data-variant="emergency">
        <div className="eu-dialog-hazard" aria-hidden="true" />
        <div className="eu-dialog-inner">
          <AlertDialogTitle className="eu-dialog-title">{title}</AlertDialogTitle>
          <AlertDialogDescription className="eu-dialog-desc">{description}</AlertDialogDescription>
          {error}
          <div className="ak-sheet-actions">
            <AlertDialogClose className="eu-btn" disabled={busy}>
              {cancelLabel}
            </AlertDialogClose>
            <Button className="eu-btn" data-variant="emergency" disabled={busy} onClick={onConfirm}>
              {busy ? "Guardando…" : confirmLabel}
            </Button>
          </div>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
