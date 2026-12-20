// Números en es-CO: «,» decimal y «.» de miles. Los campos son de texto con `inputMode="decimal"`:
// `type="number"` descarta la coma con el navegador en otro idioma («18,5» → 185, o value "").

/** Intl.NumberFormat v3 (`useGrouping: "always"`, Safari 15.4+, Chrome 106+): el `lib` de TS aún lo tipa como booleano. */
const formatters = new Map<number, Intl.NumberFormat>();
function formatter(maxFractionDigits: number): Intl.NumberFormat {
  let f = formatters.get(maxFractionDigits);
  if (!f) {
    f = new Intl.NumberFormat("es-CO", {
      maximumFractionDigits: maxFractionDigits,
      useGrouping: "always",
    } as unknown as Intl.NumberFormatOptions);
    formatters.set(maxFractionDigits, f);
  }
  return f;
}

/** Para mostrar: «6.400», «0,5», «−3», «1.200.000». */
export function formatDecimal(n: number, { maxFractionDigits = 3 } = {}): string {
  return formatter(maxFractionDigits).format(n).replace("-", "−");
}

/** Para el valor inicial de un campo: 18.5 → «18,5»; null → "". Sin separador de miles. */
export function toDecimalText(n: number | null | undefined): string {
  return n === null || n === undefined ? "" : String(n).replace(".", ",");
}

export interface ParseDecimalOptions {
  /** Acepta signo («-3», «−3»). */
  signed?: boolean;
  /**
   * Acepta separadores de miles es-CO («1.200.000», «1.200,5»): para montos. Sin esto, «6.400» es
   * ambiguo (la app muestra los miles con punto) y da NaN: se pide escribirlo sin separador.
   */
  grouping?: boolean;
}

/**
 * Texto de un campo → número. Vacío → `null`; `NaN` si no es un número.
 * «0,5», «0.5», «30», «-3» o «−3» (con `signed`), «1.200.000» (con `grouping`; ahí «1.20» es NaN).
 */
export function parseDecimal(s: string, { signed = false, grouping = false }: ParseDecimalOptions = {}): number | null {
  let raw = s.trim().replace(/\s/g, "").replace("−", "-");
  if (raw === "") return null;
  if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(raw)) {
    if (!grouping) return Number.NaN;
    raw = raw.replaceAll(".", "");
  } else if (grouping && raw.includes(".")) {
    // Con miles, el punto solo separa grupos de 3 cifras: «1.20» en un monto es un error, no 1,2.
    return Number.NaN;
  }
  const t = raw.replace(",", ".");
  const re = signed ? /^[-+]?\d*\.?\d+$/ : /^\+?\d*\.?\d+$/;
  return re.test(t) ? Number(t) : Number.NaN;
}
