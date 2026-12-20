import { expect, test } from "vitest";
import { sectionOf, type NavItem } from "./nav";

const NAV: NavItem[] = [
  { to: "/inicio", label: "Inicio" },
  { to: "/mas", label: "Más", match: ["/mas", "/ajustes"] },
];

test("la ruta exacta y sus subrutas marcan su sección", () => {
  expect(sectionOf(NAV, "/inicio")?.label).toBe("Inicio");
  expect(sectionOf(NAV, "/inicio/42")?.label).toBe("Inicio");
});
test("match agrupa subpantallas bajo su sección madre", () => {
  expect(sectionOf(NAV, "/ajustes")?.label).toBe("Más");
});
test("un prefijo que no es segmento no cuenta", () => {
  expect(sectionOf(NAV, "/inicios")).toBeUndefined();
  expect(sectionOf(NAV, "/")).toBeUndefined();
});
