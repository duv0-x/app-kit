# Contraste WCAG 2.x de los pares texto/fondo que usa app-kit (docs/design.md § 8 Contraste).
# Colores del tema Original de EVA-UI (https://www.ff.bio/r/eva-ui.json, .eu-shell y --sy-*/--af-*)
# más los ajustes del kit (--ak-*). Un color con alpha es (hex, alpha) y se compone sobre el fondo del par.
# Sale con 1 si algún par exigido falla. Uso: python3 docs/design/contrast.py
import sys
C = {
    "bg": "#060405", "surface": "#0B0607", "surface-2": "#12090A",
    "ink": "#F4E8DC", "muted": ("#F4E8DC", .62), "sy-muted": ("#F4E8DC", .58),
    "accent": "#F08724", "accent-ink": "#060405",
    "mint": "#5EE39B", "blue": "#4C96FF",
    "alert": "#E31C18",               # --eu-alert / --sy-out: solo relleno y borde
    "alert-lift": "#4A0700",          # --eu-alert-lift: texto original sobre relleno rojo
    "sy-out-ink": "#3A0603",          # texto original de Status Plate alert
    "on-alert": "#FFFFFF",            # --ak-on-alert: texto sobre relleno rojo
    "alert-text": "#FF4A3D",          # --ak-alert-text: rojo de alarma como texto
    "border": ("#F08724", .50),       # --eu-border original (inputs, tablas)
    "border-strong": ("#F08724", .62),  # ajuste del kit: borde de controles
    "af-field": "#D9261C", "af-ink": "#0D0302",  # Alert Flash danger: palabra roja sobre banda negra
}
def rgb(h): return [int(h[i:i + 2], 16) for i in (1, 3, 5)]
def solido(v, fondo):
    if isinstance(v, str): return v
    h, a = v; f, b = rgb(h), rgb(fondo)
    return "#" + "".join(f"{round(f[i] * a + b[i] * (1 - a)):02x}" for i in range(3))
def L(h):
    c = [x / 255 for x in rgb(h)]
    c = [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]
def cr(a, b):
    a, b = sorted([L(a), L(b)], reverse=True); return (a + 0.05) / (b + 0.05)
def par(a, b):
    fondo = solido(C[b], C["bg"]); return cr(solido(C[a], fondo), fondo)
# (texto, fondo, mínimo, dónde). mínimo 0 = se reporta y no se usa (el original que se reemplaza).
P = []
for f in ("ink", "muted", "accent", "mint", "blue", "alert-text"):
    for b in ("bg", "surface", "surface-2"):
        P.append((f, b, 4.5, "texto de la app"))
P += [
    ("sy-muted", "bg", 4.5, "Status Plate neutral"),
    ("accent-ink", "accent", 4.5, "botón primario, tab/segmento activo"),
    ("on-alert", "alert", 4.5, "Status Plate alert, botón emergency"),
    ("sy-out-ink", "alert", 0, "original de Status Plate alert: NO se usa"),
    ("alert-lift", "alert", 0, "original de botón emergency: NO se usa"),
    ("alert", "bg", 0, "--eu-alert como texto: NO se usa (solo relleno/borde)"),
    ("af-field", "af-ink", 3, "palabra de la franja Alert Flash (unos 36 px, 800: texto grande)"),
    ("border-strong", "bg", 3, "borde de inputs y controles"),
    ("border-strong", "surface", 3, "borde de inputs y controles"),
    ("border", "bg", 0, "--eu-border original en controles: NO se usa"),
    ("mint", "bg", 3, "relleno de Meter/Level Bars óptimo"),
    ("accent", "bg", 3, "relleno de Meter subóptimo"),
    ("alert", "bg", 3, "relleno de Meter crítico, borde de alarma"),
]

# Temas Salvia y Durazno (docs/design.md § 3 Tokens y § 4 Temas). Colores sólidos, sin alpha: los
# valores son los de la tabla de mapeo de tokens y los de la hoja de temas de @app-kit/ui.
T = {
    "salvia-claro": {
        "bg": "#F8F7F4", "surface": "#FFFFFF", "surface-2": "#EFEDE7",
        "ink": "#2E3832", "muted": "#5D6470",
        "accent": "#4E6B57", "accent-ink": "#FFFFFF", "accent-soft": "#E3EBE3",
        "ok": "#2D6E47", "ok-soft": "#E1F0E5", "warn": "#80600F", "warn-soft": "#F6EDD3",
        "alert": "#C0392B", "on-alert": "#FFFFFF", "alert-text": "#A8322A", "alert-soft": "#FBE9E6",
        "blue": "#3F6496", "border": "#848F86", "border-soft": "#E3E0D9",
        "statusbar": "#2F3B33", "statusbar-ink": "#FFFFFF",
    },
    "salvia-oscuro": {
        "bg": "#121614", "surface": "#191E1B", "surface-2": "#212823",
        "ink": "#D9E0DA", "muted": "#A9B3AB",
        "accent": "#9DB8A4", "accent-ink": "#121614", "accent-soft": "#2A3A2F",
        "ok": "#86CFA0", "ok-soft": "#1E3326", "warn": "#E0C171", "warn-soft": "#3A321C",
        "alert": "#F28B82", "on-alert": "#2A0E0B", "alert-text": "#FF9A8F", "alert-soft": "#3D1F1C",
        "blue": "#93B2E6", "border": "#6E7D72", "border-soft": "#2C352F",
        "statusbar": "#121614", "statusbar-ink": "#FFFFFF",
    },
    "durazno-claro": {
        "bg": "#FFF9F5", "surface": "#FFFFFF", "surface-2": "#FDEEE6",
        "ink": "#3D3436", "muted": "#6E6461",
        "accent": "#9C5643", "accent-ink": "#FFFFFF", "accent-soft": "#FCE9DF",
        "ok": "#3A6B4B", "ok-soft": "#E4F0E6", "warn": "#7F5F14", "warn-soft": "#F7ECD2",
        "alert": "#C0392B", "on-alert": "#FFFFFF", "alert-text": "#A8322A", "alert-soft": "#FBE6E3",
        "blue": "#4A6699", "border": "#9A837C", "border-soft": "#F2DDD2",
        "statusbar": "#4A3A3D", "statusbar-ink": "#FFFFFF",
    },
    "durazno-oscuro": {
        "bg": "#2A2024", "surface": "#342A2F", "surface-2": "#3E3338",
        "ink": "#EFE4DE", "muted": "#CDBDB4",
        "accent": "#F2B79C", "accent-ink": "#2A2024", "accent-soft": "#4A3833",
        "ok": "#8FD3A6", "ok-soft": "#24352B", "warn": "#E8C67E", "warn-soft": "#453A26",
        "alert": "#F28B82", "on-alert": "#2A0E0B", "alert-text": "#FFA196", "alert-soft": "#4A2826",
        "blue": "#A3BCEB", "border": "#9A847D", "border-soft": "#4A3D42",
        "statusbar": "#2A2024", "statusbar-ink": "#FFFFFF",
    },
}
PT = []
for f in ("ink", "muted", "accent", "ok", "warn", "alert-text", "blue"):
    for b in ("bg", "surface", "surface-2"):
        PT.append((f, b, 4.5, "texto de la app"))
PT += [
    ("accent-ink", "accent", 4.5, "Button primario, segmento activo"),
    ("accent", "accent-soft", 4.5, "pestaña activa de la barra inferior"),
    ("ok", "ok-soft", 4.5, "Status Plate ok"),
    ("warn", "warn-soft", 4.5, "Status Plate warn"),
    ("muted", "surface-2", 4.5, "Status Plate neutral sobre surface-2"),
    ("on-alert", "alert", 4.5, "Status Plate alert, Button emergency"),
    ("alert-text", "alert-soft", 4.5, "palabra de la Alert Flash y Alert emergency"),
    ("statusbar-ink", "statusbar", 4.5, "hora y batería de iOS sobre la franja"),
    ("border", "bg", 3, "borde de inputs y controles"),
    ("border", "surface", 3, "borde de inputs y controles"),
    ("accent", "bg", 3, "borde del Button y del segmento, relleno de Meter subóptimo"),
    ("ok", "bg", 3, "relleno de Meter óptimo"),
    ("alert", "bg", 3, "relleno de Meter crítico, borde de alarma"),
    ("alert", "surface", 3, "borde de la tarjeta con alarma"),
    # Switch, Toggle, gráficos y marcas sobre rojo.
    ("accent-ink", "accent", 3, "Switch encendido: perilla sobre el riel; Toggle presionado (texto: ver Button)"),
    ("border", "surface", 3, "Switch apagado: borde del riel"),
    ("muted", "surface", 3, "Switch apagado: perilla sobre el riel"),
    ("accent", "surface", 3, "Line/Bar Chart: 1.ª serie sobre la tarjeta"),
    ("blue", "surface", 3, "Line/Bar Chart: 2.ª serie sobre la tarjeta"),
    ("alert", "surface", 3, "Line Chart: línea de límite"),
    ("warn", "warn-soft", 4.5, "Line Chart: pastilla «Aviso»"),
    ("alert-text", "alert-soft", 4.5, "Line Chart: pastilla «Alarma»"),
    ("on-alert", "alert", 4.5, "«!» u otra marca sobre relleno rojo"),
]
def par_t(t, a, b):
    return cr(t[a], t[b])
bad = 0
print("| Texto | Fondo | Ratio | Mín. | Uso |\n|-------|-------|-------|------|-----|")
for a, b, m, uso in P:
    r = par(a, b)
    flag = "" if (m == 0 or r >= m) else "  <-- FALLA"; bad += bool(flag)
    print(f"| `{a}` | `{b}` | {r:.2f} | {m if m else '—'} | {uso} |{flag}")
for name, t in T.items():
    print(f"\n### {name}\n\n| Texto | Fondo | Ratio | Mín. | Uso |\n|-------|-------|-------|------|-----|")
    for a, b, m, uso in PT:
        r = par_t(t, a, b)
        flag = "" if r >= m else "  <-- FALLA"; bad += bool(flag)
        print(f"| `{a}` `{t[a]}` | `{b}` `{t[b]}` | {r:.2f} | {m} | {uso} |{flag}")
# Los colores de los temas deben ser los del CSS del paquete: si alguien cambia un token en themes.css
# y no aquí, esta comprobación falla en vez de dar verde con valores viejos.
import pathlib
css = "".join(
    (pathlib.Path(__file__).resolve().parents[2] / "packages/ui/src/styles" / f).read_text().lower()
    for f in ("kit.css", "themes.css")
)
for name, t in T.items():
    for k, v in t.items():
        if isinstance(v, str) and v.lower() not in css:
            print(f"✗ {name}: {k} = {v} no está en kit.css/themes.css")
            bad += 1
sys.exit(1 if bad else 0)
