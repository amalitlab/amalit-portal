import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

// #3281: an object `color` assembled from a template literal or `+` with a part
// the guard cannot resolve reports `unresolved`, wherever the object appears.
const scanAt = (file: string, source: string) => inspectSource(file, source, fixtureColors);
const sites = [
  ['key block', 'src/example.svelte', (v: string) => `{#key (${v}, key)}<p>x</p>{/key}`],
  ['expression tag', 'src/example.svelte', (v: string) => `<p>{(${v}, y)}</p>`],
  ['if block', 'src/example.svelte', (v: string) => `{#if (${v}, flag)}x{/if}`],
  ['script block', 'src/example.svelte', (v: string) => `<script>const style = ${v};</script>`],
  ['ts file', 'src/example.ts', (v: string) => `export const style = ${v};`],
] as const;
const assembled = [
  ['interpolated template', '`#c4${x}`'],
  ['plus with a trailing identifier', "'#c4' + x"],
  ['plus with a leading identifier', "x + '#c4'"],
  ['parenthesised plus', "('#c4' + x)"],
  // A numeric sum cannot be told from a string one without type inference, so it
  // reports too. Documented in the README; see #3286.
  ['numeric sum', '(+x) + (+y)'],
] as const;
// `as`, `satisfies` and `!` are TypeScript syntax: a Svelte site without
// lang="ts" would not parse them, so they are pinned in a .ts file only.
const tsWrapped = [
  ['plus under an as cast', "('#c4' + x) as string"],
  ['plus under satisfies', "('#c4' + x) satisfies string"],
  ['plus under a non-null assertion', "('#c4' + x)!"],
] as const;
const silent = [
  ['a bare identifier', 'outside'],
  ['a safe literal', "'#111111'"],
  ['a safe template', '`#111111`'],
  ['a static concatenation', "'#11' + '1111'"],
  ['a static template interpolation', "`#${'111111'}`"],
] as const;

describe('an assembled object colour the guard cannot resolve', () => {
  describe.each(sites)('at a %s', (_site, file, render) => {
    it.each(assembled)('reports %s exactly once, as unresolved only', (_name, value) => {
      const source = render(`{ color: ${value} }`);
      expect(scanAt(file, source)).toEqual([
        { file, kind: 'unresolved', signature: `dynamic object color @ color: ${value}` },
      ]);
    });
    it.each(silent)('stays silent for %s', (_name, value) => {
      expect(scanAt(file, render(`{ color: ${value} }`))).toEqual([]);
    });
    it('keeps the weak plus unresolved pair for a conditional with a weak branch', () => {
      const value = "flag ? '#c46700' : outside";
      expect(scanAt(file, render(`{ color: ${value} }`))).toEqual([
        { file, kind: 'weak', signature: `object color @ color: ${value}` },
        { file, kind: 'unresolved', signature: `dynamic object color @ color: ${value}` },
      ]);
    });
  });
});

describe('an assembled object colour under a TypeScript-only wrapper', () => {
  it.each(tsWrapped)('reports %s exactly once, as unresolved only', (_name, value) => {
    const file = 'src/example.ts';
    expect(scanAt(file, `export const style = { color: ${value} };`)).toEqual([
      { file, kind: 'unresolved', signature: `dynamic object color @ color: ${value}` },
    ]);
  });
});
