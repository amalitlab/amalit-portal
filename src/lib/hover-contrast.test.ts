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
// optional opacity modifier) on a line that paints white text, or the one
// ternary branch that carries only a fill. Light and dark both count: the ramp
// override is not theme-scoped, so a dark: hover fill is judged the same way.
const HOVER = /(?:^|[\s'"`])((?:[a-z-]+:)*)hover:bg-indigo-(\d+)(\/\d+)?/g;
type Site = { file: string; line: number; variants: string; stop: number; opacity: string | undefined; rest: number | null };
const sites: Site[] = [];
for (const file of walk(ROOT)) {
  readFileSync(file, 'utf8').split('\n').forEach((text, i) => {
    if (!/text-white/.test(text) && !/bg-indigo-600 hover:bg-indigo/.test(text)) return;
    for (const m of text.matchAll(HOVER)) {
      // The resting fill is the unprefixed (or same-variant) bg-indigo on the line.
      const variants = /disabled/.test(m[1]) ? '' : m[1];
      const re = new RegExp(`(?:^|[\\s'"\`])${variants.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}bg-indigo-(\\d+)(?![\\d/])`);
      const rest = text.match(re);
      sites.push({ file: file.replace(ROOT + '/', ''), line: i + 1, variants: m[1], stop: +m[2], opacity: m[3], rest: rest ? +rest[1] : null });
    }
  });
}
const name = (s: Site) => `${s.file}:${s.line} ${s.variants}hover:bg-indigo-${s.stop}${s.opacity ?? ''}`;
const pairRatio = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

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
    const flat = sites
      .filter((s) => !/disabled/.test(s.variants)) // a disabled control deliberately keeps its fill
      .filter((s) => s.rest !== null && pairRatio(stop(s.rest), stop(s.stop)) < 1.2)
      .map((s) => `${name(s)} vs rest indigo-${s.rest}`);
    expect(flat).toEqual([]);
  });
  it('the shipped hover stop is darker than rest and still passes', () => {
    expect(onWhite(stop(600))).toBeGreaterThanOrEqual(4.5);
    expect(onWhite(stop(700))).toBeGreaterThan(onWhite(stop(600)));
  });
});
