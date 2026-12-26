#!/usr/bin/env node
// WCAG contrast audit for styles.css. Parses both theme token blocks, composites
// alpha tints over real surfaces, and checks every text/background pair the UI uses.
// Run: node tests/contrast.mjs

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const css = fs.readFileSync(path.join(here, '..', 'styles.css'), 'utf8');

let failed = 0;

function fail(message) {
  failed += 1;
  console.error(`  ✗ ${message}`);
}

function blockFor(theme) {
  const re = new RegExp(`\\[data-theme="${theme}"\\]\\s*\\{([^}]*)\\}`, 'm');
  const match = css.match(re);
  if (!match) throw new Error(`Could not find the ${theme} token block in styles.css`);
  return match[1];
}

function parseTokens(block) {
  const tokens = {};
  const re = /--([a-zA-Z0-9-]+)\s*:\s*([^;]+);/g;
  let m;
  while ((m = re.exec(block))) {
    tokens[m[1]] = m[2].replace(/\/\*[\s\S]*?\*\//g, '').trim();
  }
  return tokens;
}

const themes = { light: parseTokens(blockFor('light')), dark: parseTokens(blockFor('dark')) };

// ── Required tokens from the design system ──────────────────────────────────

const REQUIRED = {
  light: {
    bg: '#fbfbfc', surface: '#ffffff', 'surface-2': '#f4f5f7', ink: '#181a1f', 'ink-2': '#565b66', 'ink-3': '#8b919c',
    line: '#e6e7ea', 'line-strong': '#d3d6db', accent: '#2563eb', 'on-accent': '#ffffff',
    'accent-tint': 'rgba(37, 99, 235, .08)', success: '#0d9488', warn: '#b45309', bad: '#dc2626',
  },
  dark: {
    bg: '#0e1013', surface: '#14171b', 'surface-2': '#1a1e23', ink: '#e8eaee', 'ink-2': '#9aa1ac', 'ink-3': '#6b7280',
    line: '#252a30', 'line-strong': '#323842', accent: '#7aa2ff', 'on-accent': '#0c1424',
    'accent-tint': 'rgba(122, 162, 255, .12)', success: '#34d3bd', warn: '#f0b352', bad: '#f47464',
  },
};

const norm = (value) => value.replace(/\s+/g, '').toLowerCase();

console.log('Theme tokens');
for (const theme of ['light', 'dark']) {
  for (const [name, expected] of Object.entries(REQUIRED[theme])) {
    const actual = themes[theme][name];
    if (actual == null) fail(`${theme}: missing token --${name}`);
    else if (norm(actual) !== norm(expected)) fail(`${theme}: --${name} is ${actual}, expected ${expected}`);
  }
}
console.log(`  checked ${Object.keys(REQUIRED.light).length + Object.keys(REQUIRED.dark).length} required token values`);

// ── Colour math ─────────────────────────────────────────────────────────────

function resolve(value, tokens, seen = new Set()) {
  let v = String(value).trim();
  const varMatch = v.match(/^var\(--([a-z0-9-]+)\)$/i);
  if (varMatch) {
    const name = varMatch[1];
    if (seen.has(name)) throw new Error(`Circular var --${name}`);
    seen.add(name);
    if (!(name in tokens)) throw new Error(`Missing token --${name}`);
    return resolve(tokens[name], tokens, seen);
  }
  v = v.replace(/\s+/g, '');
  if (/^#[0-9a-f]{3}$/i.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  if (/^#[0-9a-f]{6}$/i.test(v)) {
    return { r: parseInt(v.slice(1, 3), 16), g: parseInt(v.slice(3, 5), 16), b: parseInt(v.slice(5, 7), 16), a: 1, label: v.toLowerCase() };
  }
  const rgba = v.match(/^rgba?\(([^)]+)\)$/i);
  if (rgba) {
    const parts = rgba[1].split(',').map((p) => parseFloat(p));
    if (parts.length < 3 || parts.some((n) => Number.isNaN(n))) throw new Error(`Bad colour: ${value}`);
    return { r: parts[0], g: parts[1], b: parts[2], a: parts.length > 3 ? parts[3] : 1, label: v.toLowerCase() };
  }
  throw new Error(`Cannot parse colour: ${value}`);
}

function over(top, bottom) {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  const mix = (channel) => (top[`${channel}`] * top.a + bottom[`${channel}`] * bottom.a * (1 - top.a)) / a;
  return { r: mix('r'), g: mix('g'), b: mix('b'), a, label: `${top.label} over ${bottom.label}` };
}

function lum(color) {
  const channel = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(color.r) + 0.7152 * channel(color.g) + 0.0722 * channel(color.b);
}

function contrast(fg, bg) {
  const l1 = lum(fg);
  const l2 = lum(bg);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

function describe(color) {
  return color.label;
}

// ── Pair matrix ─────────────────────────────────────────────────────────────

const BASE_SURFACES = ['bg', 'surface', 'surface-2'];
const TINTS = ['accent-tint', 'success-tint', 'warn-tint', 'bad-tint'];
const INKS = ['ink', 'ink-2'];
const SEMANTIC_INKS = ['accent-ink', 'success-ink', 'warn-ink', 'bad-ink'];
const SOLID_PAIRS = [
  ['on-accent', 'accent'],
  ['on-accent', 'accent-hover'],
  ['on-bad', 'bad'],
  ['tone-a-ink', 'tone-a'],
  ['tone-b-ink', 'tone-b'],
  ['tone-c-ink', 'tone-c'],
  ['tone-d-ink', 'tone-d'],
  ['bg', 'ink'], // toast and skip link invert: page background on ink
];

const DECORATIVE = ['ink-3', 'line', 'line-strong'];
const DECORATIVE_USES = [
  '--ink-3 is used only for the memmap kernel strip marker, never text',
  'hairlines, tone bar fills, cost bars, timeline segments without labels, marker lines, and focus ring outer echo are non-text',
];

for (const themeName of ['light', 'dark']) {
  const tokens = themes[themeName];
  const bgColors = new Map();
  for (const name of BASE_SURFACES) bgColors.set(name, resolve(tokens[name], tokens));
  for (const tint of TINTS) {
    for (const base of BASE_SURFACES) {
      const top = resolve(tokens[tint], tokens);
      const bottom = bgColors.get(base);
      bgColors.set(`${tint}/${base}`, over(top, bottom));
    }
  }

  const pairs = [];
  for (const fgName of [...INKS, ...SEMANTIC_INKS]) {
    const fg = resolve(tokens[fgName], tokens);
    for (const [bgName, bg] of bgColors) pairs.push({ fgName, bgName, fg, bg, kind: 'text on surface or tint' });
  }
  for (const [fgName, bgName] of SOLID_PAIRS) {
    pairs.push({ fgName, bgName, fg: resolve(tokens[fgName], tokens), bg: resolve(tokens[bgName], tokens), kind: 'solid fill / inverted' });
  }
  // Required-but-not-in-this-list token pairs that appear in the UI:
  // - search selection uses accent-ink on accent-tint (already covered).
  // - selected weak option letter uses on-bad on bad (covered).
  // - Gantt segments use tone-*-ink on tone-* (covered).
  // - input placeholders use ink-2 on surface (covered).
  // - disabled controls use ink-2 on surface-2 (covered).
  // - toast inverts to bg on ink (covered).
  // - the only unreadable if used as text tokens are ink-3/line/line-strong, marked decorative.

  let themeFailures = 0;
  let minPair = null;
  for (const pair of pairs) {
    const ratio = contrast(pair.fg, pair.bg);
    if (!minPair || ratio < minPair.ratio) minPair = { ...pair, ratio };
    if (ratio < 4.5) {
      themeFailures += 1;
      fail(`${themeName}: ${pair.fgName} on ${pair.bgName} = ${ratio.toFixed(2)}:1 (< 4.5) [${pair.kind}]`);
    }
  }
  console.log(`\n${themeName}: ${pairs.length} text/background pairs checked, ${themeFailures} below 4.5:1`);
  console.log(`  lowest: ${minPair.fgName} on ${minPair.bgName} = ${minPair.ratio.toFixed(2)}:1`);
  console.log(`  (${describe(minPair.fg)} on ${describe(minPair.bg)})`);
  console.log('  decorative/exempt: ' + DECORATIVE.join(', '));
  for (const note of DECORATIVE_USES) console.log(`    · ${note}`);
}

// ── Guard: decorative tokens must not be used in text-declaring rules ───────

const decorativeTextHits = [];
for (const name of DECORATIVE) {
  const re = new RegExp(`(^|[;{\\s])color\\s*:\\s*var\\(--${name}\\)`, 'g');
  let m;
  while ((m = re.exec(css))) {
    const lineStart = css.lastIndexOf('\n', m.index) + 1;
    const lineEnd = css.indexOf('\n', m.index);
    const snippet = css.slice(lineStart, lineEnd === -1 ? undefined : lineEnd).trim();
    decorativeTextHits.push(`${name}: ${snippet}`);
  }
}
if (decorativeTextHits.length) {
  for (const hit of decorativeTextHits) fail(`decorative token used as text colour: ${hit}`);
} else {
  console.log('\nDecorative token guard: ink-3, line and line-strong are never used as a text colour.');
}

if (failed > 0) {
  console.error(`\n${failed} contrast/token issue(s) found.`);
  process.exitCode = 1;
} else {
  console.log('\nAll text/background pairs pass 4.5:1 in both themes; tokens match the design system.');
}
