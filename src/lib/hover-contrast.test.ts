// #3210: every white-label `hover:bg-indigo-<stop>` site must keep >= 4.5:1
// against white on hover, and hover must differ from the resting fill.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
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
// optional opacity modifier) on an element that paints white text, or the one
// ternary branch that carries only a fill. Light and dark both count: the ramp
// override is not theme-scoped, so a dark: hover fill is judged the same way.
//
// The scan reads class strings, so it is hardened against four ways to slip
// past a naive per-line read (#3254): an arbitrary opacity (`/[.5]`), a
// `not-disabled:` variant mistaken for the `disabled:` exemption, a `dark:`
// hover that inherits its resting fill from the base class, and a hover class
// on a different line from its fill. The controls below run `scanSource` on
// fixtures and fail on a mutant of each guard.
const HOVER = /(?:^|[\s'"`])((?:[a-z-]+:)*)hover:bg-indigo-(\d+)(\/(?:\d+|\[[^\]]*\]))?/g;
type Site = { file: string; line: number; variants: string; stop: number; opacity: string | undefined; rest: number | null };
const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// A `disabled:` / `aria-disabled:` control deliberately keeps its fill;
// `not-disabled:` is the opposite (it applies when enabled), so only an exact
// variant token exempts, never a substring.
const isDisabled = (variants: string) => variants.split(':').some((v) => v === 'disabled' || v === 'aria-disabled');

// The element around `idx`: from the last `<` before it to the next `<` after
// it, so a class list wrapped across lines is read as one. Source with no tag
// before it (a .ts class map) falls back to the line.
function windowAround(src: string, idx: number): { start: number; text: string } {
  const lt = src.lastIndexOf('<', idx);
  if (lt >= 0 && idx - lt < 2000) {
    const next = src.indexOf('<', idx);
    return { start: lt, text: src.slice(lt, next >= 0 ? next : src.length) };
  }
  const start = src.lastIndexOf('\n', idx) + 1;
  const nl = src.indexOf('\n', idx);
  return { start, text: src.slice(start, nl >= 0 ? nl : src.length) };
}

function scanSource(file: string, src: string): Site[] {
  const out: Site[] = [];
  for (const m of src.matchAll(HOVER)) {
    const { start, text } = windowAround(src, m.index!);
    if (!/text-white/.test(text) && !/bg-indigo-600 hover:bg-indigo/.test(text)) continue;
    // Resting fill: the same-variant bg-indigo nearest the hover; a variant
    // with none of its own (a bare `dark:hover:`) inherits the base fill.
    const variants = isDisabled(m[1]) ? '' : m[1];
    const fills = (v: string) =>
      [...text.matchAll(new RegExp(`(?:^|[\\s'"\`])${esc(v)}bg-indigo-(\\d+)(?![\\d/\\[])`, 'g'))].map((f) => ({ at: f.index!, stop: +f[1] }));
    const at = m.index! - start;
    const nearest = (xs: { at: number; stop: number }[]) => xs.sort((p, q) => Math.abs(p.at - at) - Math.abs(q.at - at))[0];
    const rest = nearest(fills(variants)) ?? (variants ? nearest(fills('')) : undefined);
    out.push({
      file,
      line: src.slice(0, m.index! + (m[0].length - m[0].trimStart().length)).split('\n').length,
      variants: m[1],
      stop: +m[2],
      opacity: m[3],
      rest: rest ? rest.stop : null
    });
  }
  return out;
}
const sites: Site[] = walk(ROOT).flatMap((f) => scanSource(f.replace(ROOT + '/', ''), readFileSync(f, 'utf8')));
const name = (s: Site) => `${s.file}:${s.line} ${s.variants}hover:bg-indigo-${s.stop}${s.opacity ?? ''}`;
const pairRatio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

const flatSites = (xs: Site[]) =>
  xs
    .filter((s) => !isDisabled(s.variants)) // a disabled control deliberately keeps its fill
    .filter((s) => s.rest !== null && pairRatio(stop(s.rest), stop(s.stop)) < 1.2);
// `hover:bg-indigo-500` is not AA with white text. It may appear only on the
// unlabelled resize handle (no text to contrast); anywhere else is a regression.
const strayIndigo500 = (files: Record<string, string>) =>
  Object.entries(files).flatMap(([file, src]) =>
    src.split('\n').flatMap((l, i) =>
      /hover:bg-indigo-500/.test(l) && !(file.endsWith('MemoryBrowser.svelte') && /cursor-col-resize/.test(l)) ? [`${file}:${i + 1}`] : []
    )
  );
const btn = (cls: string) => `<button class="${cls}">Go</button>`;

describe('white-label indigo hover fills (#3210)', () => {
  it('finds the sites', () => expect(sites.length).toBeGreaterThan(50));
  it('every hover stop meets 4.5:1 against white', () => {
    const bad = sites.filter((s) => onWhite(stop(s.stop)) < 4.5).map((s) => `${name(s)} = ${onWhite(stop(s.stop)).toFixed(2)}`);
    expect(bad).toEqual([]);
  });
  it('no hover fill is translucent (an opacity modifier would blend it toward the page)', () => {
    expect(sites.filter((s) => s.opacity).map(name)).toEqual([]);
  });
  it('every site has a resting fill, and hover is perceptibly different from it', () => {
    const missing = sites.filter((s) => s.rest === null).map(name);
    expect(missing).toEqual([]);
    const flat = flatSites(sites).map((s) => `${name(s)} vs rest indigo-${s.rest}`);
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
  it('does not exempt not-disabled: as if it were disabled:', () => {
    expect(isDisabled('disabled:')).toBe(true);
    expect(isDisabled('aria-disabled:')).toBe(true);
    expect(isDisabled('not-disabled:')).toBe(false);
    const flat = flatSites(scanSource('x.svelte', btn('bg-indigo-600 text-white not-disabled:hover:bg-indigo-600')));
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
  it('sees a hover class on a different line from its fill and its text-white', () => {
    const src = '<button\n  class="bg-indigo-600 px-3\n    text-white\n    hover:bg-indigo-600/50"\n>Go</button>';
    const [s] = scanSource('x.svelte', src);
    expect(s).toMatchObject({ stop: 600, opacity: '/50', rest: 600, line: 4 });
  });
  it('flags hover:bg-indigo-500 anywhere but the resize handle', () => {
    const handle = 'class="cursor-col-resize bg-zinc-200 dark:hover:bg-indigo-500"';
    expect(strayIndigo500({ 'src/lib/components/MemoryBrowser.svelte': handle })).toEqual([]);
    expect(strayIndigo500({ 'src/lib/components/Other.svelte': handle })).toHaveLength(1);
    expect(strayIndigo500({ 'src/lib/components/MemoryBrowser.svelte': btn('text-white hover:bg-indigo-500') })).toHaveLength(1);
  });
  it('finds no stray hover:bg-indigo-500 in the app source', () => {
    const files = Object.fromEntries(walk(ROOT).map((f) => [f.replace(ROOT + '/', ''), readFileSync(f, 'utf8')]));
    expect(strayIndigo500(files)).toEqual([]);
  });
});
