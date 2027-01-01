/**
 * portal#3812: the node editor's "Edges saved." box and the edge page's "Edge saved." box had the dark-green classes only, so in light mode
 * they rendered as a dark box. Each now carries the light variant beside the dark one, in the classes the portal's other success boxes use
 * (`border-green-300 bg-green-50 text-green-700` with `dark:border-green-800 dark:bg-green-950 dark:text-green-300`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const here = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');

/** The class string of the element that holds `{mustache}`. */
function classOfBoxHolding(source: string, mustache: string): string {
  const at = source.indexOf(mustache);
  expect(at, `${mustache} is in the page`).toBeGreaterThan(-1);
  const open = source.lastIndexOf('<div class="', at);
  return source.slice(open + '<div class="'.length, source.indexOf('"', open + '<div class="'.length));
}

const LIGHT = ['border-green-300', 'bg-green-50', 'text-green-700'];
const DARK = ['dark:border-green-800', 'dark:bg-green-950', 'dark:text-green-300'];

describe('success boxes carry a light and a dark variant (#3812)', () => {
  for (const [name, file, mustache] of [
    ['the node editor "Edges saved." box', './+page.svelte', '{edgesActionSuccess}'],
    ['the edge page "Edge saved." box', './edges/[edgeId]/+page.svelte', '{actionSuccess}'],
  ] as const) {
    it(name, () => {
      const classes = classOfBoxHolding(here(file), mustache).split(/\s+/);
      for (const c of [...LIGHT, ...DARK]) expect(classes, c).toContain(c);
      // The bare dark classes are gone: a dark box with no `dark:` prefix is what showed in light mode.
      for (const c of ['border-green-800', 'bg-green-950', 'text-green-300']) expect(classes, c).not.toContain(c);
    });
  }
});
