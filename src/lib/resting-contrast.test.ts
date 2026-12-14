// #3253: a resting indigo fill under a white label must reach 4.5:1. #3210 (hover-contrast.test.ts) judges
// hover fills only, so indigo-500 (3.96:1) stayed at rest on buttons, filter badges and the chat bubble.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const css = readFileSync(join(ROOT, 'app.css'), 'utf8');

function contrastWithWhite(stop: number): number {
  const hex = css.match(new RegExp(`--color-indigo-${stop}:\\s*(#[0-9a-fA-F]{6})`))?.[1];
  if (!hex) throw new Error(`indigo-${stop} not found in app.css`);
  const [r, g, b] = [1, 3, 5]
    .map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05);
}

function walk(dir: string, out: string[] = []): string[] {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (p.endsWith('.svelte') || (p.endsWith('.ts') && !/\.test\.ts$/.test(p))) out.push(p);
  }
  return out;
}

// Every indigo fill that is not a hover, focus or active one, with the line it is written on.
// `classes` is the quoted string the fill is written in, which is what belongs to the one element (or branch).
type Fill = { at: string; text: string; classes: string; stop: number; opacity: string | undefined };
const fillsIn = (where: string, text: string): Fill[] =>
  text.split(/["'`]/).flatMap((classes) =>
    [...classes.matchAll(/(?<![\w-])((?:[a-z0-9-]+:)*)bg-indigo-(\d+)(\/(?:[\d.]+|\[[^\]]*\]))?/g)]
      .filter(([, variants]) => !/hover|focus|active/.test(variants))
      .map((m) => ({ at: `${where} ${m[0]}`, text, classes, stop: Number(m[2]), opacity: m[3] }))
  );
const fills: Fill[] = walk(ROOT).flatMap((file) =>
  readFileSync(file, 'utf8')
    .split('\n')
    .flatMap((text, i) => fillsIn(`${relative(ROOT, file)}:${i + 1}`, text))
);

// A dark fill whose own class string gives the label its own near-black dark colour carries no white text in that theme.
// Whole tokens only: `hover:dark:text-zinc-950` leaves the resting label white.
const has = (f: Fill, token: RegExp) => f.classes.split(/\s+/).some((c) => token.test(c));
const darkInk = (f: Fill) => /\bdark:bg-/.test(f.at) && has(f, /^dark:text-zinc-950$/);
// Element opacity dims the label and the fill together toward the page, in any spelling: a step, `[0.5]` or
// `(--var)`, under `dark:` or a breakpoint. A hover, focus, active or disabled variant is not the resting state.
// Only the variants are read for a state: `(--inactive-opacity)` names a value, not `active:`.
const OPACITY = /^((?:[a-z0-9-]+:)*)(opacity-(?:\d+|\[[^\]]*\]|\([^)]*\)))$/;
const FULL = /^opacity-(?:100|\[(?:1|100%)\])$/;
const dimmed = (f: Fill) =>
  f.classes.split(/\s+/).some((c) => {
    const [, variants, utility] = c.match(OPACITY) ?? [];
    return utility !== undefined && !/hover|focus|active|disabled/.test(variants) && !FULL.test(utility);
  });

const whiteLabelled = (all: Fill[]) => all.filter((f) => /\btext-white\b/.test(f.text) && !darkInk(f));
// A translucent fill blends toward whatever is behind it, which the source does not say, so it is refused.
const unreadable = (all: Fill[]) => whiteLabelled(all).filter((f) => f.opacity !== undefined || dimmed(f) || contrastWithWhite(f.stop) < 4.5);

// The elements that may hold a mid-ramp fill because they paint no text: column resize handles, the
// MemoryBrowser drag handle's state directive, the small status dots and the navigation progress bar.
const TEXTLESS = [/cursor-col-resize/, /^\s*class:(dark:)?bg-indigo-\d+=\{dragging\}\s*$/, /\bh-(1\.5|2) w-\1 rounded-full\b/, /\banimate-pulse bg-indigo-/];

describe('resting indigo fills (#3253)', () => {
  const labelled = whiteLabelled(fills);

  it('finds the fills', () => expect(labelled.length).toBeGreaterThan(50));

  it('every resting fill written beside a white label is opaque and meets 4.5:1', () => {
    expect(unreadable(fills).map((f) => f.at)).toEqual([]);
  });

  // The check above reads one line at a time, so a label set on another line would pass it. A mid-ramp
  // fill is therefore allowed only on the textless shapes, whatever its line says about text.
  it('a fill white cannot be read on (indigo 300 to 500) is used only on textless elements', () => {
    const mid = fills.filter((f) => f.stop >= 300 && f.stop <= 500 && !darkInk(f));
    expect(mid.length).toBeGreaterThan(0);
    expect(mid.filter((f) => !TEXTLESS.some((shape) => shape.test(f.text))).map((f) => f.at)).toEqual([]);
  });

  const flagged = (line: string) => unreadable(fillsIn('fixture', line)).map((f) => f.at);

  it('accepts an opaque deep fill, and a dark fill that brings its own dark label', () => {
    expect(flagged('<b class="bg-indigo-600 text-white">')).toEqual([]);
    expect(flagged('<b class="bg-indigo-900 text-white dark:bg-indigo-400 dark:text-zinc-950">')).toEqual([]);
  });

  it('flags a translucent fill, which blends toward the page behind it', () => {
    expect(flagged('<b class="bg-indigo-600/50 text-white">')).toHaveLength(1);
    expect(flagged('<b class="bg-indigo-700/[0.4] text-white">')).toHaveLength(1);
  });

  it("flags a white label beside a sibling's dark text colour", () => {
    expect(flagged('<b class="dark:bg-indigo-500 text-white"></b><i class="dark:text-zinc-950">')).toHaveLength(1);
  });

  it('flags a white label whose dark text colour applies on hover only', () => {
    expect(flagged('<b class="dark:bg-indigo-500 text-white hover:dark:text-zinc-950">')).toHaveLength(1);
  });

  // The stale Select button in SelectMemory: white on indigo-600 at half opacity is about 2:1 on a white dialog.
  it('flags element-level opacity on the fill, but not on a state variant', () => {
    expect(flagged('<b class="bg-indigo-600 text-white opacity-50">')).toHaveLength(1);
    expect(flagged('<b class="bg-indigo-600 text-white dark:opacity-75">')).toHaveLength(1);
    expect(flagged('<b class="bg-indigo-600 text-white disabled:opacity-50 opacity-100">')).toEqual([]);
  });

  it('flags arbitrary, variable and responsive element opacity', () => {
    for (const token of ['opacity-[0.5]', 'dark:opacity-[0.5]', 'opacity-[50%]', 'opacity-(--dim)', 'sm:opacity-50'])
      expect(flagged(`<b class="bg-indigo-600 text-white ${token}">`), token).toHaveLength(1);
    expect(flagged('<b class="bg-indigo-600 text-white hover:opacity-[0.5] disabled:sm:opacity-50">')).toEqual([]);
  });

  // `inactive` contains `active`: only a variant names a state, never the value.
  it('flags opacity whose value contains a state name', () => {
    for (const token of ['opacity-(--inactive-opacity)', 'dark:opacity-[var(--hover-dim)]'])
      expect(flagged(`<b class="bg-indigo-600 text-white ${token}">`), token).toHaveLength(1);
  });

  it('accepts literal full opacity in any spelling, and nothing that only starts like it', () => {
    for (const token of ['opacity-100', 'opacity-[1]', 'dark:opacity-[100%]'])
      expect(flagged(`<b class="bg-indigo-600 text-white ${token}">`), token).toEqual([]);
    for (const token of ['opacity-1', 'opacity-[1%]', 'opacity-[10%]', 'opacity-[0.1]'])
      expect(flagged(`<b class="bg-indigo-600 text-white ${token}">`), token).toHaveLength(1);
  });
});
