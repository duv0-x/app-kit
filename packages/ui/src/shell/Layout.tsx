import { useEffect } from "react";
import { Link, Outlet, useLocation, useNavigationType } from "react-router";
import { sectionOf, type NavItem } from "./nav";

/** Id del `<h1>` de cada pantalla: recibe el foco al navegar. */
export const TITLE_ID = "ak-title";

/**
 * Barra inferior fija + contenido (la ruta hija). La cabecera la pone cada pantalla con <Screen>.
 * `nav`: los destinos de la app (4–5; lo demás, en una pantalla «Más»).
 */
export function Layout({ nav, label = "Principal" }: { nav: readonly NavItem[]; label?: string }) {
  const { pathname } = useLocation();
  const navType = useNavigationType();
  const current = sectionOf(nav, pathname);

  // Solo al navegar hacia adelante (un enlace): el foco va al título de la pantalla nueva para que
  // el lector de pantalla anuncie el cambio, y se sube al inicio. La carga inicial (POP), un
  // redirect (REPLACE) y «atrás» (POP) no mueven ni el foco ni el scroll.
  useEffect(() => {
    if (navType !== "PUSH") return;
    document.getElementById(TITLE_ID)?.focus();
    window.scrollTo(0, 0);
  }, [pathname, navType]);

  return (
    <>
      <Outlet />
      <nav className="ak-nav" aria-label={label}>
        {nav.map((n) => (
          <Link
            key={n.to}
            to={n.to}
            className="eu-tab"
            // "page" en la pantalla misma; "true" en la sección madre de una subpantalla.
            aria-current={current?.to === n.to ? (pathname === n.to ? "page" : "true") : undefined}
          >
            {n.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
