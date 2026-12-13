import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

const scan = (source: string) => inspectSource('src/example.svelte', source, fixtureColors);
const sites = [
  ['key', (value: string) => `{#key (${value}, key)}<p>x</p>{/key}`],
  ['class directive', (value: string) => `<div class:active={(${value}, flag)}></div>`],
  ['transition directive', (value: string) => `<div transition:fade={${value}}></div>`],
  ['in directive', (value: string) => `<div in:fade={${value}}></div>`],
  ['out directive', (value: string) => `<div out:fade={${value}}></div>`],
  ['animate directive', (value: string) => `{#each items as item (item)}<div animate:flip={${value}}></div>{/each}`],
  ['function binding', (value: string) => `<input bind:value={() => (${value}, current), v => (current = v)} />`],
  ['svelte element tag', (value: string) => `<svelte:element this={(${value}, 'div')}></svelte:element>`],
  ['each binding default', (value: string) => `{#each items as { x = ${value} }}<p>{x}</p>{/each}`],
  ['snippet binding default', (value: string) => `{#snippet render({ x = ${value} })}<p>{x}</p>{/snippet}`],
] as const;

describe('direct colour writes at additional Svelte expression sites', () => {
  it('uses the existing title expression as a control', () => {
    expect(scan(`<div title={({ color: '#c46700' }, 'x')}></div>`)).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: "object color @ color: '#c46700'" },
    ]);
  });
  it.each(sites)('reports a direct colour write in %s exactly once', (_name, render) => {
    expect(scan(render("{ color: '#c46700' }"))).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: "object color @ color: '#c46700'" },
    ]);
  });
  it.each(sites)('retains the unresolved alternative in %s exactly once', (_name, render) => {
    expect(scan(render("{ color: flag ? '#c46700' : outside }"))).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: "object color @ color: flag ? '#c46700' : outside" },
      { file: 'src/example.svelte', kind: 'unresolved', signature: "dynamic object color @ color: flag ? '#c46700' : outside" },
    ]);
  });
  it.each(sites)('reports a direct style colour assignment in %s', (_name, render) => {
    expect(scan(render("el.style.color = '#c46700'"))).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: "style color @ el.style.color = '#c46700'" },
    ]);
  });
  it.each(sites)('retains an unresolved dynamic cssText write in %s', (_name, render) => {
    expect(scan(render('el.style.cssText = value'))).toEqual([
      { file: 'src/example.svelte', kind: 'unresolved', signature: 'dynamic cssText @ el.style.cssText = value' },
    ]);
  });
  it.each(sites)('does not report a safe literal at %s', (_name, render) => {
    expect(scan(render("{ color: '#111111' }"))).toEqual([]);
  });
  it.each(sites)('does not expand class-write coverage in %s', (_name, render) => {
    expect(scan(render('el.classList.add(classes)'))).toEqual([]);
  });
  it('leaves html-expression coverage unchanged', () => {
    expect(scan("{@html ({ color: '#c46700' }, html)}")).toEqual([
      { file: 'src/example.svelte', kind: 'unresolved', signature: "dynamic HTML @ {@html ({ color: '#c46700' }, html)}" },
    ]);
  });
  it('accepts shorthand class directives, ordinary bindings, and static element tags without findings', () => {
    for (const source of [
      '<div class:active></div>',
      '<input bind:value={current} />',
      '<div bind:this={element}></div>',
      '<svelte:element this="div"></svelte:element>',
    ]) expect(scan(source), source).toEqual([]);
  });
  it('inspects both function binding expressions without duplicating either write', () => {
    const source = `<input bind:value={() => ({ color: '#c46700' }, current), v => (consume({ color: '#fb8500' }), current = v)} />`;
    expect(scan(source)).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: "object color @ color: '#c46700'" },
      { file: 'src/example.svelte', kind: 'weak', signature: "object color @ color: '#fb8500'" },
    ]);
  });
  it.each([
    `{#each items as { group: [x = { color: '#c46700' }] }}<p>{x}</p>{/each}`,
    `{#snippet render({ group: [x = { color: '#c46700' }] })}<p>{x}</p>{/snippet}`,
  ])('inspects nested binding-pattern defaults: %s', (source) => {
    expect(scan(source)).toEqual([{ file: 'src/example.svelte', kind: 'weak', signature: "object color @ color: '#c46700'" }]);
  });
});
