import { BrowserRouter, Route, Routes } from "react-router";
import { Layout, type NavItem } from "@app-kit/ui";
import { Inicio } from "@/screens/Inicio";
import { Ajustes } from "@/screens/Ajustes";
import { NoEncontrada } from "@/screens/NoEncontrada";

// The bottom bar: 3–5 destinations (docs/design.md of app-kit § Estructura común).
const NAV: NavItem[] = [
  { to: "/", label: "Inicio" },
  { to: "/ajustes", label: "Ajustes" },
];

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Layout nav={NAV} />}>
          <Route index element={<Inicio />} />
          <Route path="ajustes" element={<Ajustes />} />
          <Route path="*" element={<NoEncontrada />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
