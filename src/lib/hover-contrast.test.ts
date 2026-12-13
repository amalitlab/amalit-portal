// #3210: every white-label `hover:bg-indigo-<stop>` site must keep >= 4.5:1
// against white on hover, and hover must differ from the resting fill.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'svelte/compiler';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const css = readFileSync(join(ROOT, 'app.css'), 'utf8');

function stop(n: number): string {
  const m = css.match(new RegExp(`--color-indigo-${n}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m) throw new Error(`indigo-${n} not found in app.css`);
  return m[1];
}
function lum(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) =>
    v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  );
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const onWhite = (hex: string) => 1.05 / (lum(hex) + 0.05);

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.svelte') || (p.endsWith('.ts') && !/\.test\.ts$/.test(p))) out.push(p);
  }
  return out;
}

// Every hover indigo fill (light, `dark:` and other stacked variants, with an
// optional opacity modifier) in a class list that paints white text, or the one
// ternary branch that carries only a fill. Light and dark both count: the ramp
// override is not theme-scoped, so a dark: hover fill is judged the same way.
//
// The scan reads class strings, so it is hardened against the ways a naive
// per-line read slips (#3254): an arbitrary opacity (`/[.5]`), a
// `not-disabled:` variant mistaken for the `disabled:` exemption, a `dark:`
// hover that inherits its resting fill from the base class (or from an
// intermediate stacked variant), a hover class on a different line from its
// fill, and a `text-white` that is a label or another attribute rather than a
// class. The controls below run `scanSource` on fixtures and fail on a mutant
// of each guard.
// One variant: a word (`dark`, `aria-disabled`) or an arbitrary variant (`[&>svg]`).
const VARIANT = String.raw`(?:\[[^\]\s]*\]|[a-z-]+):`;
const HOVER = new RegExp(String.raw`(?:^|[\s'"\`])((?:${VARIANT})*)hover:bg-indigo-(\d+)(\/(?:\d+|\[[^\]]*\]))?`, 'g');
type Site = { file: string; line: number; variants: string; stop: number; opacity: string | undefined; rest: number | null };
// A `disabled:` / `aria-disabled:` control deliberately keeps its fill;
// `not-disabled:` is the opposite (it applies when enabled), so only an exact
// variant token exempts, never a substring.
const isDisabled = (variants: string) => tokens(variants).some((v) => v === 'disabled' || v === 'aria-disabled');
// A variant list as tokens; an arbitrary variant stays one token even if it holds a colon.
const tokens = (variants: string): string[] => variants.match(/\[[^\]]*\]|[^:]+/g) ?? [];

// Every `class` attribute value in a .svelte source, as [start, end) ranges,
// read from the parsed template (svelte/compiler), so text that merely looks
// like `class="..."` inside another attribute's value is never a class value
// (#3270). A hover class outside any of them (a .ts class map, a script
// string) falls back to its own line. A source that does not parse is an
// error naming the file.
type Ast = { type: string; name?: string; start: number; end: number; value?: unknown; attributes?: Ast[]; [k: string]: unknown };
function parseSvelte(file: string, src: string): Ast {
  try {
    return parse(src, { modern: true }) as unknown as Ast;
  } catch (e) {
    throw new Error(`hover-contrast: cannot parse ${file}: ${(e as Error).message}`);
  }
}
function elementsOf(root: Ast): Ast[] {
  const out: Ast[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(walk);
    const node = n as Ast;
    if (Array.isArray(node.attributes) && typeof node.type === 'string' && node.type !== 'Script') out.push(node);
    for (const v of Object.values(node)) if (v && typeof v === 'object') walk(v);
  };
  walk(root);
  return out;
}
// The [start, end) of an attribute's value, or null for a valueless one.
function valueRange(a: Ast): [number, number] | null {
  const v = a.value;
  if (Array.isArray(v) && v.length) return [(v[0] as Ast).start, (v[v.length - 1] as Ast).end];
  if (v && typeof v === 'object' && !Array.isArray(v)) return [(v as Ast).start, (v as Ast).end];
  return null;
}
const attrOf = (el: Ast, name: string) => (el.attributes ?? []).find((a) => a.type === 'Attribute' && a.name === name);
// A class-carrying attribute is `class` or a component class prop (`inputClass`).
const isClassProp = (name: string | undefined) => !!name && /^class$|[a-z]Class$/.test(name);
// Only attributes that carry prose are skipped; every other attribute (`classes=`,
// `className=`, an object prop) keeps the line fallback, so the guard fails closed.
const isProseAttr = (name: string | undefined) => !!name && /^(title|alt|placeholder|label|aria-.+|data-.+)$/.test(name);
function attrRanges(file: string, src: string): { classes: [number, number][]; prose: [number, number][] } {
  const out = { classes: [] as [number, number][], prose: [] as [number, number][] };
  if (!file.endsWith('.svelte')) return out;
  for (const el of elementsOf(parseSvelte(file, src)))
    for (const a of el.attributes ?? []) {
      const r = a.type === 'Attribute' ? valueRange(a) : null;
      if (r && isClassProp(a.name)) out.classes.push(r);
      else if (r && isProseAttr(a.name)) out.prose.push(r);
    }
  return out;
}

const lineOf = (src: string, idx: number) => ({
  start: src.lastIndexOf('\n', idx) + 1,
  end: src.indexOf('\n', idx) < 0 ? src.length : src.indexOf('\n', idx)
});

function scanSource(file: string, src: string): Site[] {
  const out: Site[] = [];
  const { classes: ranges, prose } = attrRanges(file, src);
  // A whole utility token: it must start at a boundary, so the part of
  // `[&>svg]:bg-indigo-600` after the colon is not read as a bare fill.
  const fillRe = new RegExp(String.raw`(?<![^\s'"\`{(])((?:${VARIANT})*)bg-indigo-(\d+)(?![\d/[\w-])`, 'g');
  for (const m of src.matchAll(HOVER)) {
    const idx = m.index! + (m[0].length - m[0].trimStart().length);
    // Text inside a prose attribute's value (a title, a data- attribute) is not a class.
    if (prose.some(([a, b]) => idx >= a && idx < b)) continue;
    const range = ranges.find(([a, b]) => idx >= a && idx < b);
    const { start, end } = range ? { start: range[0], end: range[1] } : lineOf(src, idx);
    const text = src.slice(start, end);
    if (!/(?<![\w-])text-white(?![\w-])/.test(text) && !/bg-indigo-600 hover:bg-indigo/.test(text)) continue;
    // Resting fill: the most specific non-hover fill whose variants are all
    // active at this site (a bare `dark:hover:` inherits the base fill; a
    // `dark:focus:hover:` is judged against `dark:` before the base). Ties go
    // to the fill nearest the hover, which keeps a ternary's branches apart.
    const active = new Set(isDisabled(m[1]) ? [] : tokens(m[1]));
    const rest = [...text.matchAll(fillRe)]
      .map((f) => ({ at: f.index!, vs: tokens(f[1]), stop: +f[2] }))
      .filter((f) => !f.vs.includes('hover') && f.vs.every((v) => active.has(v)))
      .sort((p, q) => q.vs.length - p.vs.length || Math.abs(p.at - (idx - start)) - Math.abs(q.at - (idx - start)))[0];
    out.push({
      file,
      line: src.slice(0, idx).split('\n').length,
      variants: m[1],
      stop: +m[2],
      opacity: m[3],
      rest: rest ? rest.stop : null
    });
  }
  return out;
}
// A failed read names the file, so a broken source tree is not a bare ENOENT
// from test collection.
function readSource(f: string): string {
  try {
    return readFileSync(f, 'utf8');
  } catch (e) {
    throw new Error(`hover-contrast: cannot read ${f}: ${(e as Error).message}`);
  }
}
const sources = Object.fromEntries(walk(ROOT).map((f) => [f.replace(ROOT + '/', ''), readSource(f)]));
const sites: Site[] = Object.entries(sources).flatMap(([f, src]) => scanSource(f, src));
const name = (s: Site) => `${s.file}:${s.line} ${s.variants}hover:bg-indigo-${s.stop}${s.opacity ?? ''}`;
const pairRatio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const sitesWithFlatHover = (xs: Site[]) =>
  xs
    .filter((s) => !isDisabled(s.variants)) // a disabled control deliberately keeps its fill
    .filter((s) => s.rest !== null && pairRatio(stop(s.rest), stop(s.stop)) < 1.2);
const translucentSites = (xs: Site[]) => xs.filter((s) => s.opacity);
// A translucent fill blends toward its backdrop (white here, the worst case for
// white text), so the contrast that matters is the composited colour's.
const alphaOf = (opacity: string) => {
  // `/50` is a percentage; `/[...]` is a CSS value, so a bare number is a fraction.
  const bracketed = opacity.slice(1).startsWith('[');
  const raw = opacity.slice(1).replace(/^\[|\]$/g, '');
  const n = !bracketed || raw.endsWith('%') ? parseFloat(raw) / 100 : parseFloat(raw);
  if (Number.isNaN(n)) throw new Error(`hover-contrast: cannot read opacity ${opacity}`); // never let NaN pass as AA
  return n;
};
const compositedOnWhite = (s: Site) => {
  const hex = stop(s.stop);
  let a = 1;
  if (s.opacity) {
    try {
      a = alphaOf(s.opacity);
    } catch (e) {
      throw new Error(`${(e as Error).message} at ${s.file}:${s.line}`);
    }
  }
  const ch = [1, 3, 5].map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * a + 255 * (1 - a)).toString(16).padStart(2, '0'));
  return onWhite('#' + ch.join(''));
};
const sitesBelowAA = (xs: Site[]) => xs.filter((s) => compositedOnWhite(s) < 4.5);

// `hover:bg-indigo-500` is not AA with white text. It may appear only on the
// unlabelled resize handle (no text to contrast): the element in MemoryBrowser
// whose class carries `cursor-col-resize` and that is wired to `startDrag` by
// `onmousedown`. The handler is the handle's stable identity, so a stray
// `cursor-col-resize` element, wherever it sits in the file, is not exempt.
// Anywhere else is a regression.
const INDIGO_500 = /(?<![\w-])hover:bg-indigo-500(?![\w-])/g;
const HANDLE_FILE = 'lib/components/MemoryBrowser.svelte';
function handleRanges(file: string, src: string): [number, number][] {
  if (file !== HANDLE_FILE) return [];
  const found = elementsOf(parseSvelte(file, src)).flatMap((el) => {
    const c = attrOf(el, 'class');
    const r = c && valueRange(c);
    const drag = attrOf(el, 'onmousedown');
    const v = drag?.value as Ast | undefined;
    const e = v && !Array.isArray(v) && v.type === 'ExpressionTag' ? (v.expression as Ast | undefined) : undefined;
    const wired = e?.type === 'Identifier' && e.name === 'startDrag';
    return r && wired && /(?<![\w-])cursor-col-resize(?![\w-])/.test(src.slice(r[0], r[1])) ? [r] : [];
  });
  if (found.length > 1) throw new Error(`hover-contrast: ${file} has ${found.length} resize handles wired to startDrag; expected one`);
  return found;
}
const strayIndigo500 = (files: Record<string, string>) =>
  Object.entries(files).flatMap(([file, src]) => {
    const handles = handleRanges(file, src);
    return [...src.matchAll(INDIGO_500)]
      .filter((m) => !handles.some(([a, b]) => m.index! >= a && m.index! < b))
      .map((m) => `${file}:${src.slice(0, m.index!).split('\n').length}`);
  });
const btn = (cls: string) => `<button class="${cls}">Go</button>`;

describe('white-label indigo hover fills (#3210)', () => {
  it('finds the sites', () => expect(sites.length).toBeGreaterThan(50));
  it('every hover stop meets 4.5:1 against white', () => {
    const bad = sitesBelowAA(sites).map((s) => `${name(s)} = ${onWhite(stop(s.stop)).toFixed(2)}`);
    expect(bad).toEqual([]);
  });
  it('no hover fill is translucent (an opacity modifier would blend it toward the page)', () => {
    expect(translucentSites(sites).map(name)).toEqual([]);
  });
  it('every site has a resting fill, and hover is perceptibly different from it', () => {
    const missing = sites.filter((s) => s.rest === null).map(name);
    expect(missing).toEqual([]);
    const flat = sitesWithFlatHover(sites).map((s) => `${name(s)} vs rest indigo-${s.rest}`);
    expect(flat).toEqual([]);
  });
  it('the shipped hover stop is darker than rest and still passes', () => {
    expect(onWhite(stop(600))).toBeGreaterThanOrEqual(4.5);
    expect(onWhite(stop(700))).toBeGreaterThan(onWhite(stop(600)));
  });
});

// #3254: each control feeds the scanner a source that exercises one gap and
// asserts the gap is seen. Each fails on its mutant (see the PR for the runs).
describe('hover-contrast scanner controls (#3254)', () => {
  it('reads an arbitrary opacity as an opacity, not a bare stop', () => {
    for (const op of ['/[.5]', '/[0.5]', '/50']) {
      const [s] = scanSource('x.svelte', btn(`bg-indigo-600 text-white hover:bg-indigo-700${op}`));
      expect(s.stop).toBe(700);
      expect(s.opacity).toBe(op);
    }
  });
  it('a translucent hover fill fails the translucency check, an opaque one passes', () => {
    const opaque = scanSource('x.svelte', btn('bg-indigo-600 text-white hover:bg-indigo-700'));
    const clear = scanSource('x.svelte', btn('bg-indigo-600 text-white hover:bg-indigo-700/[.5]'));
    expect(sitesBelowAA(opaque)).toEqual([]);
    expect(translucentSites(opaque)).toEqual([]);
    expect(translucentSites(clear)).toHaveLength(1);
  });
  it('does not exempt not-disabled: as if it were disabled:', () => {
    expect(isDisabled('disabled:')).toBe(true);
    expect(isDisabled('aria-disabled:')).toBe(true);
    expect(isDisabled('not-disabled:')).toBe(false);
    const flat = sitesWithFlatHover(scanSource('x.svelte', btn('bg-indigo-600 text-white not-disabled:hover:bg-indigo-600')));
    expect(flat).toHaveLength(1);
  });
  it('judges a dark:hover: site against the inherited base fill', () => {
    const [inherit] = scanSource('x.svelte', btn('bg-indigo-600 text-white dark:hover:bg-indigo-700'));
    expect(inherit.rest).toBe(600);
    const [own] = scanSource('x.svelte', btn('bg-indigo-600 text-white dark:bg-indigo-500 dark:hover:bg-indigo-700'));
    expect(own.rest).toBe(500);
    // no fill anywhere: still reported as missing rather than passing silently
    const [none] = scanSource('x.svelte', btn('text-white dark:hover:bg-indigo-700'));
    expect(none.rest).toBeNull();
  });
  it('resolves the resting fill from every variant active at a stacked hover', () => {
    const src = btn('dark:bg-indigo-700 text-white bg-indigo-600 dark:focus:hover:bg-indigo-700');
    const [s] = scanSource('x.svelte', src);
    expect(s.rest).toBe(700); // dark: fill, not the base 600
    expect(sitesWithFlatHover([s])).toHaveLength(1);
    // a fill under a variant that is not active at the hover does not count
    const [t] = scanSource('x.svelte', btn('bg-indigo-600 md:bg-indigo-800 text-white dark:hover:bg-indigo-700'));
    expect(t.rest).toBe(600);
  });
  it('sees a hover class on a different line from its fill and its text-white', () => {
    const src = '<button\n  class="bg-indigo-600 px-3\n    text-white\n    hover:bg-indigo-600/50"\n>Go</button>';
    const [s] = scanSource('x.svelte', src);
    expect(s).toMatchObject({ stop: 600, opacity: '/50', rest: 600, line: 4 });
  });
  it('does not stop at a < inside a class expression', () => {
    const src = `<button class={count < 3 ? 'bg-indigo-600 text-white hover:bg-indigo-600' : 'x'}>Go</button>`;
    expect(sitesWithFlatHover(scanSource('x.svelte', src))).toHaveLength(1);
    const arrow = `<button class={items.some((i) => i.a > 1) ? 'bg-indigo-600 text-white hover:bg-indigo-600' : ''}>Go</button>`;
    expect(sitesWithFlatHover(scanSource('x.svelte', arrow))).toHaveLength(1);
  });
  it('takes text-white only from the class attribute, not a label or another attribute', () => {
    // (a `bg-indigo-600 hover:bg-indigo-*` pair is always scanned: the original ternary-branch rule)
    expect(scanSource('x.svelte', '<button class="bg-indigo-500 hover:bg-indigo-700">text-white</button>')).toEqual([]);
    expect(scanSource('x.svelte', '<button data-tone="text-white" class="bg-indigo-500 hover:bg-indigo-700">Go</button>')).toEqual([]);
    expect(scanSource('x.svelte', btn('bg-indigo-600 text-white hover:bg-indigo-700'))).toHaveLength(1);
  });
  it('flags hover:bg-indigo-500 anywhere but the resize handle', () => {
    const handle = '<div class="cursor-col-resize bg-zinc-200 dark:hover:bg-indigo-500" onmousedown={startDrag}></div>';
    const mb = HANDLE_FILE;
    expect(strayIndigo500({ [mb]: handle })).toEqual([]);
    expect(strayIndigo500({ 'src/lib/components/Other.svelte': handle })).toHaveLength(1);
    expect(strayIndigo500({ [mb]: btn('text-white hover:bg-indigo-500') })).toHaveLength(1);
  });
  it('scopes the resize-handle exception to that handle, however the source is laid out', () => {
    const mb = HANDLE_FILE;
    // wrapped across lines: still the handle
    expect(strayIndigo500({ [mb]: '<div\n  class="w-1 cursor-col-resize\n    dark:hover:bg-indigo-500"\n  onmousedown={startDrag}\n></div>' })).toEqual([]);
    // a different element on the same line does not inherit the exception
    const shared = '<div class="cursor-col-resize" onmousedown={startDrag}></div><button class="bg-indigo-600 text-white hover:bg-indigo-500">Go</button>';
    expect(strayIndigo500({ [mb]: shared })).toHaveLength(1);
  });
  it('matches the whole utility name, with or without an opacity', () => {
    expect(strayIndigo500({ 'x.svelte': btn('text-white hover:bg-indigo-5000') })).toEqual([]);
    expect(strayIndigo500({ 'x.svelte': btn('text-white hover:bg-indigo-500/50') })).toHaveLength(1);
    expect(strayIndigo500({ 'x.svelte': btn('text-white hover:bg-indigo-500') })).toHaveLength(1);
  });
  it('names the file when a source read fails', () => {
    expect(() => readSource('/nonexistent/x.svelte')).toThrow(/cannot read \/nonexistent\/x\.svelte/);
  });
  it('finds no stray hover:bg-indigo-500 in the app source', () => {
    expect(strayIndigo500(sources)).toEqual([]);
  });
  it('reads class = "..." with whitespace around the equals sign', () => {
    const label = '<button class = "bg-indigo-500 hover:bg-indigo-700">text-white</button>';
    expect(scanSource('x.svelte', label)).toEqual([]);
    const wrapped = '<button\n  class\n    =\n    "bg-indigo-600 px-3\n    text-white\n    hover:bg-indigo-600"\n>Go</button>';
    const [s] = scanSource('x.svelte', wrapped);
    expect(s).toMatchObject({ stop: 600, rest: 600, line: 6 });
    expect(sitesWithFlatHover([s])).toHaveLength(1);
  });
  it('does not read the tail of an arbitrary variant as a bare fill', () => {
    const [s] = scanSource('x.svelte', btn('bg-indigo-700 text-white [&>svg]:bg-indigo-600 hover:bg-indigo-700'));
    expect(s.rest).toBe(700);
    expect(sitesWithFlatHover([s])).toHaveLength(1);
    const [v] = scanSource('x.svelte', btn('bg-indigo-600 text-white [&>svg]:hover:bg-indigo-700'));
    expect(v).toMatchObject({ variants: '[&>svg]:', rest: 600 });
  });
  it('exempts the wired resize handle only in the exact file', () => {
    const handle = '<div class="cursor-col-resize dark:hover:bg-indigo-500" onmousedown={startDrag}></div>';
    expect(strayIndigo500({ ['x/' + HANDLE_FILE]: handle })).toHaveLength(1);
  });
  it('measures a translucent fill by its composited colour, an opaque one by its stop', () => {
    const [opaque] = scanSource('x.svelte', btn('bg-indigo-600 text-white hover:bg-indigo-700'));
    expect(compositedOnWhite(opaque)).toBeGreaterThanOrEqual(4.5);
    expect(sitesBelowAA([opaque])).toEqual([]);
    for (const op of ['/50', '/[.5]', '/[0.5]']) {
      const [clear] = scanSource('x.svelte', btn(`bg-indigo-600 text-white hover:bg-indigo-700${op}`));
      expect(compositedOnWhite(clear)).toBeLessThan(4.5);
      expect(sitesBelowAA([clear])).toHaveLength(1);
    }
  });
});

// #3270: the three shapes #3268's BLIND delta found, none present in src/ today.
describe('hover-contrast scanner reads real attributes (#3270)', () => {
  it('does not read another attribute\'s class="..." text as a class value', () => {
    const src = `<button title='class="bg-indigo-600 text-white hover:bg-indigo-600"' class="text-black">Go</button>`;
    expect(scanSource('x.svelte', src)).toEqual([]);
  });
  it('still reads the real class value of the same tag', () => {
    const src = `<button title="x" class="bg-indigo-600 text-white hover:bg-indigo-600">Go</button>`;
    expect(sitesWithFlatHover(scanSource('x.svelte', src))).toHaveLength(1);
  });
  it('keys the handle exemption on the element, not on source order', () => {
    const stray = '<div class="cursor-col-resize hover:bg-indigo-500"></div>';
    const handle = '<div class="cursor-col-resize dark:hover:bg-indigo-500" onmousedown={startDrag}></div>';
    expect(strayIndigo500({ [HANDLE_FILE]: stray + handle })).toHaveLength(1);
    expect(strayIndigo500({ [HANDLE_FILE]: handle })).toEqual([]);
    const other = '<div class="cursor-col-resize hover:bg-indigo-500" onmousedown={somethingElse}></div>';
    expect(strayIndigo500({ [HANDLE_FILE]: other })).toHaveLength(1);
    // the real handle losing its identifier is reported, not silently exempt
    expect(strayIndigo500({ [HANDLE_FILE]: stray + stray })).toHaveLength(2);
  });
  it('fails loudly, naming the file, on a source that does not parse', () => {
    expect(() => scanSource('broken.svelte', '<div class="a"')).toThrow(/hover-contrast: cannot parse broken\.svelte/);
  });
  it('reads a bracketed unitless opacity as a fraction', () => {
    expect(alphaOf('/[1]')).toBe(1);
    expect(alphaOf('/[0.5]')).toBe(0.5);
    expect(alphaOf('/[.5]')).toBe(0.5);
    expect(alphaOf('/[50%]')).toBe(0.5);
    expect(alphaOf('/50')).toBe(0.5);
    expect(alphaOf('/100')).toBe(1);
    expect(() => alphaOf('/[var(--a)]')).toThrow(/cannot read opacity/);
  });
  it('names the site when its opacity cannot be read', () => {
    const src = `<div>\n<button class="bg-indigo-600 text-white hover:bg-indigo-600/[var(--a)]">Go</button>\n</div>`;
    const found = scanSource('x.svelte', src);
    expect(found).toHaveLength(1);
    expect(() => sitesBelowAA(found)).toThrow(/cannot read opacity \/\[var\(--a\)\].*x\.svelte:2/);
  });
  it('reads hover classes in non-prose attributes (the guard fails closed)', () => {
    for (const attr of ['classes', 'className', 'inputClass']) {
      const src = `<Foo ${attr}="bg-indigo-600 text-white hover:bg-indigo-600" />`;
      expect(sitesWithFlatHover(scanSource('x.svelte', src))).toHaveLength(1);
    }
    const expr = `<Foo variant={cond ? 'bg-indigo-600 text-white hover:bg-indigo-600' : ''} />`;
    expect(sitesWithFlatHover(scanSource('x.svelte', expr))).toHaveLength(1);
    expect(scanSource('x.svelte', `<a aria-label="text-white hover:bg-indigo-600 bg-indigo-600" class="x">Go</a>`)).toEqual([]);
  });
  it('recognises the handle wiring from the AST, whatever the spacing', () => {
    const h = '<div class="cursor-col-resize hover:bg-indigo-500" onmousedown = { startDrag }></div>';
    expect(strayIndigo500({ [HANDLE_FILE]: h })).toEqual([]);
  });
  it('refuses a second wired resize handle', () => {
    const h = '<div class="cursor-col-resize" onmousedown={startDrag}></div>';
    expect(() => strayIndigo500({ [HANDLE_FILE]: h + h })).toThrow(/2 resize handles/);
  });
  it('reads a hover class at the start of a quoted value and in a ternary class', () => {
    const first = '<button class="hover:bg-indigo-600 bg-indigo-600 text-white">Go</button>';
    expect(sitesWithFlatHover(scanSource('x.svelte', first))).toHaveLength(1);
    const tern = `<button class={ok ? 'bg-indigo-600 text-white hover:bg-indigo-600' : 'x'}>Go</button>`;
    expect(sitesWithFlatHover(scanSource('x.svelte', tern))).toHaveLength(1);
  });
});
