import { useId, type ReactNode } from "react";
import { Input } from "@ui-sdk/react/input";

/**
 * Campo de número en es-CO: texto con `inputMode="decimal"` (teclado numérico con coma en iOS),
 * nunca `type="number"`. El valor es el texto: la app lo lee con `parseDecimal` al validar o guardar.
 * `error` (tras interactuar) pone `aria-invalid` y se enlaza con `aria-describedby`, igual que `hint`.
 */
export function DecimalField({
  label,
  value,
  onValueChange,
  onBlur,
  name,
  id,
  hint,
  error,
  placeholder,
  disabled,
  required,
}: {
  label: ReactNode;
  value: string;
  onValueChange: (value: string) => void;
  onBlur?: () => void;
  name?: string;
  id?: string;
  hint?: ReactNode;
  error?: ReactNode;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
}) {
  const auto = useId();
  const inputId = id ?? `${auto}-input`;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-err`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(" ") || undefined;
  return (
    <div className="eu-field">
      <label className="eu-field-label" htmlFor={inputId}>
        {label}
      </label>
      <Input
        id={inputId}
        name={name}
        className="eu-input"
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={placeholder}
        disabled={disabled}
        required={required}
        value={value}
        onValueChange={(v: string) => onValueChange(v)}
        onBlur={onBlur}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy}
      />
      {hint ? (
        <p id={hintId} className="ak-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="ak-field-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
