/// <reference types="node" />
// Contrasti dei token di colore (WCAG 2.2 AA) in entrambi i temi: testo 4,5:1, confini dei campi 3:1.
// Il file si legge dal disco: Vitest non elabora il CSS importato.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const css = readFileSync(fileURLToPath(new URL("./tokens.css", import.meta.url)), "utf8");

function block(selector: string): Record<string, string> {
  const start = css.indexOf(selector);
  const body = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})/g)].map((m) => [m[1], m[2]]));
}

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}

const light = block(":root {");
const dark = { ...light, ...block("(prefers-color-scheme: dark) {\n  :root {") };
const THEMES = [["chiaro", light], ["scuro", dark]] as const;

describe.each(THEMES)("tema %s", (_, t) => {
  it("testo almeno 4,5:1 sui due fondi, e sul pulsante pieno", () => {
    for (const fg of ["ink", "gray", "red"]) for (const bg of ["paper", "panel"]) expect(contrast(t[fg], t[bg]), `${fg} su ${bg}`).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t["on-ink"], t.ink)).toBeGreaterThanOrEqual(4.5);
  });
  it("confini di campi e pulsanti almeno 3:1", () => {
    for (const bg of ["paper", "panel"]) expect(contrast(t.edge, t[bg]), `edge su ${bg}`).toBeGreaterThanOrEqual(3);
  });
});

// Colori di zona (ADR 0048): gli stessi controlli dello script di validazione di dataviz. Distanza in
// OKLab ×100; la visione dei colori anomala e' simulata con Machado, Oliveira e Fernandes (2009), gravita' 1.
const MACHADO = {
  protan: [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  deutan: [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]]
} as const;
const linear = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
function oklab([r, g, b]: number[]): number[] {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
function seen(hex: string, kind?: keyof typeof MACHADO): number[] {
  const rgb = linear(hex);
  if (!kind) return oklab(rgb);
  return oklab(MACHADO[kind].map((row) => Math.max(0, Math.min(1, row[0] * rgb[0] + row[1] * rgb[1] + row[2] * rgb[2]))));
}
const deltaE = (a: string, b: string, kind?: keyof typeof MACHADO) => {
  const [x, y] = [seen(a, kind), seen(b, kind)];
  return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
};
const ZONES = ["zone-1", "zone-2", "zone-3", "zone-4", "zone-5", "zone-6", "zone-7"];

describe.each([["chiaro", light, [0.43, 0.78]], ["scuro", dark, [0.48, 0.7]]] as const)("zone, tema %s", (_, t, [minL, maxL]) => {
  const zones = ZONES.map((z) => t[z]);
  const pairs = zones.slice(1).map((z, i) => [zones[i], z, `Z${i + 1}-Z${i + 2}`] as const);

  it("ogni zona ha un colore proprio del tema", () => {
    for (const z of ZONES) expect(t[z], z).toMatch(/^#[0-9A-F]{6}$/i);
  });
  it("luminosita' dentro la banda e colore pieno", () => {
    for (const z of zones) {
      const [L, a, b] = seen(z);
      expect(L, `${z} luminosita'`).toBeGreaterThanOrEqual(minL);
      expect(L, `${z} luminosita'`).toBeLessThanOrEqual(maxL);
      expect(Math.hypot(a, b), `${z} croma`).toBeGreaterThanOrEqual(0.1);
    }
  });
  it("zone vicine distinte a vista normale (ΔE ≥ 15) e con protanopia o deuteranopia (ΔE ≥ 8)", () => {
    for (const [a, b, name] of pairs) {
      expect(deltaE(a, b), `${name} vista normale`).toBeGreaterThanOrEqual(15);
      for (const kind of ["protan", "deutan"] as const) expect(deltaE(a, b, kind), `${name} ${kind}`).toBeGreaterThanOrEqual(8);
    }
  });
  it("nessuna zona sembra l'inchiostro o il rosso di ciò che non funziona", () => {
    const limits: [string, number][] = [["ink", 12], ["red", 10]];
    for (const z of zones) for (const [token, min] of limits) expect(deltaE(z, t[token]), `${z} contro ${token}`).toBeGreaterThanOrEqual(min);
  });
  it("ogni zona si vede sul fondo (almeno 2:1)", () => {
    for (const z of zones) expect(contrast(z, t.paper), `${z} su paper`).toBeGreaterThanOrEqual(2);
  });
});

// I controlli nativi (date, menu, caselle, barre di scorrimento) seguono il tema solo se il documento lo
// dichiara con color-scheme (audit A-05).
it("color-scheme: chiaro nella radice, scuro nel tema scuro", () => {
  expect([...css.matchAll(/color-scheme:\s*(\w+);/g)].map((m) => m[1])).toEqual(["light", "dark"]);
});

// Un colore o una misura fuori da tokens.css sfuggirebbe a questi controlli e al tema scuro.
it.each(["base.css", "pages.css"])("%s usa solo i colori di tokens.css", (name) => {
  const sheet = readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect(sheet.match(/#[0-9A-Fa-f]{3,8}\b(?=[^{}]*[;}])|rgba?\([^)]*\)/g) ?? []).toEqual([]);
  const defined = new Set([...`${css}${sheet}`.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const inline = ["--n", "--parts", "--gaps", "--one", "--races", "--plot"];
  expect([...new Set([...sheet.matchAll(/var\((--[\w-]+)/g)].map((m) => m[1]))].filter((v) => !defined.has(v) && !inline.includes(v))).toEqual([]);
});

// Con un dito `:hover` resta acceso su ciò che si è toccato: un pulsante sembrerebbe ancora premuto (ADR 0109).
it.each(["base.css", "pages.css"])("%s: il passaggio del mouse vale solo dove c'è un mouse", (name) => {
  const sheet = readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  expect(sheet.split("\n").filter((l) => l.includes(":hover") && !l.includes("@media (hover: hover)"))).toEqual([]);
});
