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

// Light-theme hover utilities (no dark: prefix) on a line that paints white text.
const HOVER = /(?<![:\w-])hover:bg-indigo-(\d+)/g;
const sites: { file: string; line: number; stop: number; rest: number | null }[] = [];
for (const file of walk(ROOT)) {
  readFileSync(file, 'utf8').split('\n').forEach((text, i) => {
    if (!/text-white/.test(text) && !/bg-indigo-600 hover:bg-indigo/.test(text)) return;
    for (const m of text.matchAll(HOVER)) {
      const rest = text.match(/(?<![:\w-])bg-indigo-(\d+)/);
      sites.push({ file: file.replace(ROOT + '/', ''), line: i + 1, stop: +m[1], rest: rest ? +rest[1] : null });
    }
  });
}

describe('white-label indigo hover fills (#3210)', () => {
  it('finds the sites', () => expect(sites.length).toBeGreaterThan(50));
  it('every hover stop meets 4.5:1 against white', () => {
    const bad = sites.filter((s) => onWhite(stop(s.stop)) < 4.5).map((s) => `${s.file}:${s.line} hover indigo-${s.stop} = ${onWhite(stop(s.stop)).toFixed(2)}`);
    expect(bad).toEqual([]);
  });
  it('hover differs from the resting fill', () => {
    const same = sites.filter((s) => s.rest === s.stop).map((s) => `${s.file}:${s.line}`);
    expect(same).toEqual([]);
  });
  it('the shipped hover stop is darker than rest and still passes', () => {
    expect(onWhite(stop(600))).toBeGreaterThanOrEqual(4.5);
    expect(onWhite(stop(700))).toBeGreaterThan(onWhite(stop(600)));
  });
});
