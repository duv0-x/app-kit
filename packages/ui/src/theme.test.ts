import { beforeEach, describe, expect, test } from "vitest";
import {
  applyTheme,
  getThemePrefs,
  SCHEME_KEY,
  setScheme,
  setTheme,
  THEME_BOOT_SCRIPT,
  THEME_KEY,
  THEMES,
  type Scheme,
  type ThemePrefs,
} from "./theme";

/** El <head> de index.html antes del script inline. */
function resetHead() {
  document.head.innerHTML = '<meta name="color-scheme" content="dark"><meta name="theme-color" content="#060405">';
  delete document.documentElement.dataset.akTheme;
}

function snapshot() {
  return {
    theme: document.documentElement.dataset.akTheme ?? null,
    colorScheme: document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')?.content,
    themeColors: [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map((m) => [
      m.content,
      m.media || null,
    ]),
  };
}

beforeEach(() => {
  localStorage.clear();
  resetHead();
});

describe("THEME_BOOT_SCRIPT da lo mismo que applyTheme", () => {
  const cases: ThemePrefs[] = THEMES.flatMap((theme) =>
    ([null, "light", "dark"] as (Scheme | null)[]).map((scheme) => ({ theme, scheme })),
  );
  test.each(cases)("%o", (p) => {
    if (p.theme !== "evangelion") localStorage.setItem(THEME_KEY, p.theme);
    if (p.scheme) localStorage.setItem(SCHEME_KEY, p.scheme);
    new Function(THEME_BOOT_SCRIPT)();
    const boot = snapshot();
    resetHead();
    applyTheme(p);
    expect(snapshot()).toEqual(boot);
  });

  test("un valor guardado inválido deja Evangelion", () => {
    localStorage.setItem(THEME_KEY, "neon");
    new Function(THEME_BOOT_SCRIPT)();
    expect(snapshot()).toEqual({ theme: null, colorScheme: "dark", themeColors: [["#060405", null]] });
  });
});

describe("setTheme / setScheme", () => {
  test("Salvia con Sistema: dos theme-color con media", () => {
    setScheme(null);
    setTheme("salvia");
    expect(localStorage.getItem(THEME_KEY)).toBe("salvia");
    expect(snapshot()).toEqual({
      theme: "salvia",
      colorScheme: "light dark",
      themeColors: [
        ["#f8f7f4", "(prefers-color-scheme: light)"],
        ["#121614", "(prefers-color-scheme: dark)"],
      ],
    });
  });

  test("Evangelion borra el tema guardado pero conserva el modo", () => {
    setTheme("durazno");
    setScheme("dark");
    setTheme("evangelion");
    expect(localStorage.getItem(THEME_KEY)).toBeNull();
    expect(localStorage.getItem(SCHEME_KEY)).toBe("dark");
    expect(snapshot().colorScheme).toBe("dark");
    setTheme("durazno");
    expect(getThemePrefs()).toEqual({ theme: "durazno", scheme: "dark" });
    expect(snapshot().themeColors).toEqual([["#2a2024", null]]);
  });
});
