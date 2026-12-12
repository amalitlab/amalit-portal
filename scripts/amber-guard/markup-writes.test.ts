import { describe, expect, it } from 'vitest';
import * as guard from './amber-guard';

const scan = (source: string) => guard.inspectSource('src/example.svelte', source);
const sites = [
  (expr: string) => `<button on:click={() => ${expr}}>x</button>`,
  (expr: string) => `<div use:action={${expr}}></div>`,
  (expr: string) => `<div {@attach (${expr}, action)}></div>`,
  (expr: string) => `{@render draw(${expr})}`,
  (expr: string) => `{#if true}{@const value = ${expr}}<p>{value}</p>{/if}`,
  (expr: string) => `{#if (${expr}, flag)}x{/if}`,
  (expr: string) => `{#each (${expr}, items) as item}{item}{/each}`,
  (expr: string) => `{#await (${expr}, promise)}pending{/await}`,
];

describe('markup write sites', () => {
  it.each(sites.map((render, index) => ({ render, index })))('checks dynamic class writes at site $index', ({ render }) => {
    expect(scan(render('el.classList.add(cls)')).some((x) => x.kind === 'unresolved')).toBe(true);
  });
  it.each(sites.map((render, index) => ({ render, index })))('checks weak colour writes at site $index', ({ render }) => {
    expect(scan(render("el.style.color = '#c46700'")).some((x) => x.kind === 'weak')).toBe(true);
  });
  it('preserves ordinary onclick and spread findings without duplicates', () => {
    expect(scan('<button onclick={() => el.classList.add(cls)}>x</button>').filter((x) => x.signature.startsWith('dynamic classList @'))).toHaveLength(1);
    const spread = scan('<div {...(el.classList.add(cls), props)}></div>');
    expect(spread.filter((x) => x.signature.startsWith('spread attribute @'))).toHaveLength(1);
    expect(spread.filter((x) => x.signature.startsWith('dynamic classList @'))).toHaveLength(1);
  });
});

describe('colour writes and split classes', () => {
  it.each([
    `<p style="color: {x ? '#c46700' : '#111'}">x</p>`,
    `<button onclick={() => el.style.color = x ? '#c46700' : '#111'}>x</button>`,
    `<button onclick={() => el.style.setProperty('color', x ? '#c46700' : '#111')}>x</button>`,
  ])('reports a weak or unresolved conditional colour: %s', (source) => {
    expect(scan(source).some((x) => x.kind === 'weak' || x.kind === 'unresolved')).toBe(true);
  });
  it('reports dynamic setAttribute style writes', () => {
    expect(scan(`<button onclick={() => el.setAttribute('style', css)}>x</button>`).some((x) => x.kind === 'unresolved')).toBe(true);
  });
  it.each([`{'text'}-amber-600`, `text{'-'}amber-600`, `text-amber{'-600'}`, `text-amber-6{x ? '00' : '01'}`])('detects a split weak class: %s', (value) => {
    expect(scan(`<p class="${value}">x</p>`).some((x) => x.kind === 'weak' || x.kind === 'unresolved')).toBe(true);
  });
});

describe('palette source', () => {
  it('exports a parser for the current five amber overrides', () => {
    expect(typeof (guard as unknown as { parseAmberPalette?: unknown }).parseAmberPalette).toBe('function');
  });
});
