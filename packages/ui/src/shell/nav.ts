/** Un destino de la barra inferior. `match`: prefijos de ruta que la marcan (por defecto, `[to]`). */
export interface NavItem {
  to: string;
  label: string;
  match?: readonly string[];
}

/** Sección madre de una ruta: la que queda marcada en la barra inferior. */
export function sectionOf(nav: readonly NavItem[], pathname: string): NavItem | undefined {
  return nav.find((n) => (n.match ?? [n.to]).some((m) => pathname === m || pathname.startsWith(`${m}/`)));
}
