// tsc no copia CSS: lleva src/**/*.css a dist/ con la misma estructura (styles/index.css los importa).
import { cpSync } from "node:fs";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src", import.meta.url));
const dist = fileURLToPath(new URL("../dist", import.meta.url));
cpSync(src, dist, { recursive: true, filter: (p) => !/\.[cm]?tsx?$/.test(p) && !p.endsWith(".md") });
