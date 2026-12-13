import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

const scan = (source: string) => inspectSource('src/example.svelte', source, fixtureColors);
const weak = (signature: string) => ({ file: 'src/example.svelte', kind: 'weak', signature });
const unresolved = (signature: string) => ({ file: 'src/example.svelte', kind: 'unresolved', signature });
const OBJ = "{ color: '#c46700' }";
const OBJ_SIG = "object color @ color: '#c46700'";

describe('expression-site edge cases from the #3246 review', () => {
  it.each([
    ['each object rest beside a default', `{#each items as { a = ${OBJ}, ...rest }}<p>{a}</p>{/each}`],
    ['each array rest default', `{#each items as [first, ...[x = ${OBJ}]]}<p>{x}</p>{/each}`],
    ['snippet array rest default', `{#snippet render(first, ...[x = ${OBJ}])}<p>{x}</p>{/snippet}`],
    ['each arrow default', `{#each items as { fn = () => (${OBJ}, 1) }}<p>{fn}</p>{/each}`],
    ['snippet arrow default', `{#snippet render({ fn = () => (${OBJ}, 1) })}<p>{fn}</p>{/snippet}`],
    ['snippet typed default', `<script lang="ts"></script>{#snippet render({ x = ${OBJ} }: { x?: object })}<p>{x}</p>{/snippet}`],
  ])('reports the write in %s exactly once', (_name, source) => {
    expect(scan(source)).toEqual([weak(OBJ_SIG)]);
  });
  it.each([
    ['each object rest beside a default', "{#each items as { a = { color: '#111111' }, ...rest }}<p>{a}</p>{/each}"],
    ['each arrow default', "{#each items as { fn = () => ({ color: '#111111' }, 1) }}<p>{fn}</p>{/each}"],
    ['snippet typed default', "<script lang=\"ts\"></script>{#snippet render({ x = { color: '#111111' } }: { x?: object })}<p>{x}</p>{/snippet}"],
  ])('stays clean for a safe literal in %s', (_name, source) => {
    expect(scan(source)).toEqual([]);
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
  });
});
