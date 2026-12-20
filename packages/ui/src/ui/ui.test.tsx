import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { useState } from "react";
import { AppShell } from "../shell/AppShell";
import { Screen } from "../shell/Screen";
import { setScheme, setTheme } from "../theme";
import { DecimalField } from "./DecimalField";
import { ThemeSection } from "./ThemeSection";
import { useToast } from "./Toast";

beforeEach(() => {
  // jsdom no trae matchMedia.
  vi.stubGlobal("matchMedia", (q: string) => ({
    matches: false,
    media: q,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  // jsdom tampoco trae la Web Animations API (las salidas de @ui-sdk la esperan).
  if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => [];
  localStorage.clear();
  setScheme(null);
  setTheme("evangelion");
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

function app(ui: React.ReactNode, { url = "/", demo = false } = {}) {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <AppShell appName="Demo" demo={demo}>
        {ui}
      </AppShell>
    </MemoryRouter>,
  );
}

test("Screen pone el título del documento con el nombre de la app", () => {
  app(<Screen title="Inicio">hola</Screen>);
  expect(document.title).toBe("Inicio · Demo");
  expect(screen.getByRole("heading", { level: 1, name: "Inicio" })).toBeTruthy();
});

test("?estado=error solo con demo", () => {
  app(<Screen title="Inicio">contenido</Screen>, { url: "/?estado=error" });
  expect(screen.queryByRole("alert")).toBeNull();
  cleanup();
  app(<Screen title="Inicio">contenido</Screen>, { url: "/?estado=error", demo: true });
  expect(screen.getByRole("alert").textContent).toContain("No se pudo cargar inicio");
  expect(screen.queryByText("contenido")).toBeNull();
});

test("ThemeSection: elegir Salvia lo aplica y muestra el modo", () => {
  app(<ThemeSection />);
  expect(screen.getByText("Evangelion es solo oscuro.")).toBeTruthy();
  fireEvent.click(screen.getByText("Salvia"));
  expect(document.documentElement.dataset.akTheme).toBe("salvia");
  expect(screen.getByText("Ahora: claro, como el teléfono.")).toBeTruthy();
  fireEvent.click(screen.getByText("Oscuro"));
  expect(localStorage.getItem("ak-scheme")).toBe("dark");
});

test("DecimalField: texto con teclado decimal y error enlazado", () => {
  function Field() {
    const [v, setV] = useState("");
    return <DecimalField label="Monto" value={v} onValueChange={setV} error={v === "x" ? "No es un número" : undefined} />;
  }
  app(<Field />);
  const input = screen.getByLabelText("Monto") as HTMLInputElement;
  expect(input.type).toBe("text");
  expect(input.inputMode).toBe("decimal");
  fireEvent.input(input, { target: { value: "x" } });
  expect(input.getAttribute("aria-invalid")).toBe("true");
  const err = screen.getByText("No es un número");
  expect(input.getAttribute("aria-describedby")).toContain(err.id);
});

test("toasts: máximo 2 y se van a los 8 s", () => {
  vi.useFakeTimers();
  let toast: ReturnType<typeof useToast> = () => {};
  function Grab() {
    toast = useToast();
    return null;
  }
  app(<Grab />);
  act(() => {
    toast({ message: "uno" });
    toast({ message: "dos" });
    toast({ message: "tres" });
  });
  expect(screen.queryByText("uno")).toBeNull();
  expect(screen.getByText("tres")).toBeTruthy();
  act(() => vi.advanceTimersByTime(8000));
  expect(screen.queryByText("tres")).toBeNull();
});
