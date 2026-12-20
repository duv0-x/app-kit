import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Routes } from "react-router";
import { Button } from "@ui-sdk/react/button";
import "../src/styles/index.css";
import {
  AppShell,
  ConfirmSheet,
  DecimalField,
  Empty,
  EvaMeter,
  EvaStatTile,
  EvaStatusPlate,
  Layout,
  parseDecimal,
  formatDecimal,
  Screen,
  setScheme,
  setTheme,
  Sheet,
  ThemeSection,
  THEMES,
  useToast,
  type NavItem,
  type Theme,
} from "../src/index";

// Solo para las capturas: ?tema=salvia|durazno|evangelion&modo=light|dark fija el tema al cargar.
const q = new URLSearchParams(location.search);
const tema = q.get("tema");
if (tema && THEMES.includes(tema as Theme)) setTheme(tema as Theme);
const modo = q.get("modo");
if (modo === "light" || modo === "dark") setScheme(modo);

const NAV: NavItem[] = [
  { to: "/", label: "Inicio" },
  { to: "/vacio", label: "Vacío" },
  { to: "/ajustes", label: "Ajustes" },
];

function Inicio() {
  const toast = useToast();
  const [amount, setAmount] = useState("1.250.000");
  const [touched, setTouched] = useState(false);
  const [sheet, setSheet] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const parsed = parseDecimal(amount, { grouping: true });
  const bad = touched && parsed !== null && Number.isNaN(parsed);
  return (
    <Screen title="Inicio" aside="Demo">
      <section className="ak-section" aria-labelledby="resumen">
        <h2 id="resumen" className="ak-section-title">
          Resumen
        </h2>
        <EvaStatTile label="Total" value={formatDecimal(3_450_000)} unit="COP" caption="Datos de ejemplo" />
        <div className="ak-card">
          <EvaStatusPlate tone="ok" label="Al día" />
          <EvaStatusPlate tone="warn" label="Hoy" />
          <EvaStatusPlate tone="alert" label="Vencido" />
          <EvaStatusPlate tone="neutral" label="Próximo" />
        </div>
        <EvaMeter label="Presupuesto" value={250} min={0} max={1200} low={300} high={900} optimum={1200} />
      </section>
      <section className="ak-section" aria-labelledby="campo">
        <h2 id="campo" className="ak-section-title">
          Campo decimal
        </h2>
        <DecimalField
          label="Monto (COP)"
          value={amount}
          onValueChange={setAmount}
          onBlur={() => setTouched(true)}
          hint={parsed !== null && !Number.isNaN(parsed) ? `Se guarda: ${formatDecimal(parsed)}` : "Con punto de miles y coma decimal."}
          error={bad ? "Escribe un número, como 1.250.000 o 0,5." : undefined}
        />
        <Button className="eu-btn ak-btn-block" data-variant="primary" onClick={() => toast({ message: "Guardado.", action: { label: "Deshacer", run: () => setAmount("") } })}>
          Mostrar un toast
        </Button>
        <Button className="eu-btn ak-btn-block" onClick={() => setSheet(true)}>
          Abrir hoja
        </Button>
        <Button className="eu-btn ak-btn-block" data-variant="emergency" onClick={() => setConfirm(true)}>
          Borrar…
        </Button>
      </section>
      <Sheet open={sheet} onOpenChange={setSheet} title="Una hoja" description="Dialog de EVA-UI desde abajo.">
        <div className="ak-sheet-actions">
          <Button className="eu-btn" onClick={() => setSheet(false)}>
            Cancelar
          </Button>
          <Button className="eu-btn" data-variant="primary" onClick={() => setSheet(false)}>
            Listo
          </Button>
        </div>
      </Sheet>
      <ConfirmSheet
        open={confirm}
        onOpenChange={setConfirm}
        title="¿Borrar el ejemplo?"
        description="No se puede deshacer."
        confirmLabel="Borrar"
        onConfirm={() => setConfirm(false)}
      />
    </Screen>
  );
}

function Vacio() {
  return (
    <Screen title="Vacío">
      <Empty text="Aún no hay nada aquí." action={{ label: "Agregar el primero", to: "/" }} />
    </Screen>
  );
}

function Ajustes() {
  return (
    <Screen title="Ajustes">
      <ThemeSection />
    </Screen>
  );
}

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <StrictMode>
      <AppShell appName="Demo" demo>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout nav={NAV} />}>
              <Route index element={<Inicio />} />
              <Route path="vacio" element={<Vacio />} />
              <Route path="ajustes" element={<Ajustes />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AppShell>
    </StrictMode>,
  );
