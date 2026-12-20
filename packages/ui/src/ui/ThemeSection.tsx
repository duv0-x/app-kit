import { useId } from "react";
import { Radio, RadioGroup, RadioIndicator } from "@ui-sdk/react/radio";
import { SegmentedControl, SegmentedControlItem } from "@ui-sdk/react/segmented-control";
import { setScheme, setTheme, THEME_INFO, THEMES, useSystemDark, useThemePrefs, type Theme } from "../theme";

/**
 * Sección «Temas» de Ajustes (docs/design.md § Temas; guía dark-mode-toggle): tema por tarjetas con
 * muestra y, fuera de Evangelion, el modo Sistema/Claro/Oscuro. Se aplica al instante, sin Guardar.
 */
export function ThemeSection({ title = "Temas" }: { title?: string }) {
  const { theme, scheme } = useThemePrefs();
  const systemDark = useSystemDark();
  const ids = useId();
  return (
    <section className="ak-section ak-themes" aria-labelledby={`${ids}-title`}>
      <h2 id={`${ids}-title`} className="ak-section-title">
        {title}
      </h2>
      <fieldset className="ak-theme-fieldset">
        {/* El fieldset ya nombra el grupo: sin aria-labelledby, «Tema» no se anuncia dos veces. */}
        <legend className="eu-field-label">Tema</legend>
        <RadioGroup<Theme>
          className="eu-radio-group ak-theme-cards"
          value={theme}
          onValueChange={(v) => {
            if (v !== null && v !== theme) setTheme(v);
          }}
        >
          {THEMES.map((t) => (
            <label key={t} className="eu-radio-row ak-theme-card">
              <Radio value={t} className="eu-radio-btn">
                <RadioIndicator className="eu-radio-dot" />
              </Radio>
              <span className="eu-check-label">{THEME_INFO[t].name}</span>
              <span className="ak-swatch" aria-hidden="true">
                {THEME_INFO[t].swatch.map((c) => (
                  <i key={c} style={{ background: c }} />
                ))}
              </span>
            </label>
          ))}
        </RadioGroup>
      </fieldset>
      {theme === "evangelion" ? (
        <p className="ak-muted">Evangelion es solo oscuro.</p>
      ) : (
        <>
          <div className="eu-field">
            <span className="eu-field-label" id={`${ids}-mode`}>
              Modo
            </span>
            <SegmentedControl
              className="eu-seg ak-seg-full"
              aria-labelledby={`${ids}-mode`}
              value={scheme ?? "system"}
              onValueChange={(v) => {
                if (v === "system" || v === "light" || v === "dark") setScheme(v === "system" ? null : v);
              }}
            >
              <SegmentedControlItem value="system" className="eu-seg-item">
                Sistema
              </SegmentedControlItem>
              <SegmentedControlItem value="light" className="eu-seg-item">
                Claro
              </SegmentedControlItem>
              <SegmentedControlItem value="dark" className="eu-seg-item">
                Oscuro
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
          {scheme === null ? <p className="ak-muted">Ahora: {systemDark ? "oscuro" : "claro"}, como el teléfono.</p> : null}
        </>
      )}
    </section>
  );
}
