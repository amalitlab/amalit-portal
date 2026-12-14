import { describe, expect, it } from 'vitest';
import { compile } from 'svelte/compiler';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

const scan = (source: string) => inspectSource('src/example.svelte', source, fixtureColors);
const weak = (signature: string) => ({ file: 'src/example.svelte', kind: 'weak', signature });
const unresolved = (signature: string) => ({ file: 'src/example.svelte', kind: 'unresolved', signature });
const OBJ = "{ color: '#c46700' }";
const OBJ_SIG = "object color @ color: '#c46700'";
const OPEN = "{ color: flag ? '#c46700' : outside }";
const OPEN_SIG = "object color @ color: flag ? '#c46700' : outside";
const patternSites = [
  ['each object rest beside a default', (v: string) => `{#each items as { a = ${v}, ...rest }}<p>{a}</p>{/each}`],
  ['each array rest default', (v: string) => `{#each items as [first, ...[x = ${v}]]}<p>{x}</p>{/each}`],
  ['each arrow default', (v: string) => `{#each items as { fn = () => (${v}, 1) }}<p>{fn}</p>{/each}`],
  ['snippet array default', (v: string) => `{#snippet render([x = ${v}])}<p>{x}</p>{/snippet}`],
  ['snippet arrow default', (v: string) => `{#snippet render({ fn = () => (${v}, 1) })}<p>{fn}</p>{/snippet}`],
  ['snippet typed default', (v: string) => `<script lang="ts"></script>{#snippet render({ x = ${v} }: { x?: object })}<p>{x}</p>{/snippet}`],
] as const;

describe('expression-site edge cases from the #3246 review', () => {
  it.each(patternSites)('reports the write in %s exactly once', (_name, render) => {
    expect(scan(render(OBJ))).toEqual([weak(OBJ_SIG)]);
  });
  it.each(patternSites)('retains the unresolved alternative in %s exactly once', (_name, render) => {
    expect(scan(render(OPEN))).toEqual([weak(OPEN_SIG), unresolved(`dynamic ${OPEN_SIG}`)]);
  });
  it.each(patternSites)('stays clean for a safe literal in %s', (_name, render) => {
    expect(scan(render("{ color: '#111111' }"))).toEqual([]);
  });
  it('compiles every fixture, so the parser alone cannot admit an impossible form', () => {
    for (const [, render] of patternSites) expect(() => compile(render(OBJ), { generate: false })).not.toThrow();
  });
  it.each([
    ['getter', `<input bind:value={() => ((${OBJ}, 1), current), v => (current = v)} />`],
    ['setter', `<input bind:value={() => current, v => ((${OBJ}, 1), current = v)} />`],
  ])('inspects a parenthesised sequence in the function binding %s once', (_name, source) => {
    expect(scan(source)).toEqual([weak(OBJ_SIG)]);
  });
  it.each([
    ['template literal', "{ color: `#c46700` }", "object color @ color: `#c46700`"],
    ['concatenation', "{ color: '#c4' + '6700' }", "object color @ color: '#c4' + '6700'"],
  ])('reports a %s colour value', (_name, value, signature) => {
    expect(scan(`{#key (${value}, key)}<p>x</p>{/key}`)).toEqual([weak(signature)]);
  });
  it.each([
    ['key', (v: string) => `{#key (${v}, key)}<p>x</p>{/key}`],
    ['class directive', (v: string) => `<div class:active={(${v}, flag)}></div>`],
    ['transition directive', (v: string) => `<div transition:fade={${v}}></div>`],
    ['function binding', (v: string) => `<input bind:value={() => (${v}, current), v => (current = v)} />`],
    ['svelte element tag', (v: string) => `<svelte:element this={(${v}, 'div')}></svelte:element>`],
  ])('reports a literal cssText colour at %s exactly once and a clean one not at all', (_name, render) => {
    const source = render("el.style.cssText = 'color:#c46700'");
    expect(scan(source)).toEqual([weak(`color:#c46700 @ ${source}`)]);
    expect(scan(render("el.style.cssText = 'x'"))).toEqual([]);
    expect(scan(render("el.style.cssText = 'color:#111111'"))).toEqual([]);
  });
});
