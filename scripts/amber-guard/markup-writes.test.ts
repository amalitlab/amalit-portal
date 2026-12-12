import { describe, expect, it } from 'vitest';
import * as guard from './amber-guard';

const colors = ['#ffd166', '#ffb703', '#fb8500', '#e07600', '#c46700'];
const scan = (source: string) => (guard.inspectSource as unknown as (file: string, source: string, colors: string[]) => ReturnType<typeof guard.inspectSource>)('src/example.svelte', source, colors);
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
  it('does not duplicate findings when an expression is nested', () => {
    expect(scan('<button on:click={() => el.classList.add(cls)}>x</button>').filter((x) => x.signature.startsWith('dynamic classList @'))).toHaveLength(1);
    expect(scan('{#if (el.classList.add(cls), flag)}x{/if}').filter((x) => x.signature.startsWith('dynamic classList @'))).toHaveLength(1);
    expect(scan('{#each items as item (el.classList.add(cls), item.id)}x{/each}').filter((x) => x.signature.startsWith('dynamic classList @'))).toHaveLength(1);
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
  it('leaves safe literals and non-colour properties alone while retaining unknowns', () => {
    for (const source of [
      `<p style="color: {x ? '#111111' : '#222222'}">x</p>`,
      `<p style="color: {x === '#c46700' ? '#111111' : '#222222'}">x</p>`,
      `<p style="background: {x ? '#c46700' : '#111111'}; color: #222222">x</p>`,
      `<button onclick={() => el.style.color = x ? '#111111' : '#222222'}>x</button>`,
      `<button onclick={() => el.style.setProperty('background', css)}>x</button>`,
      `<p class="dark:text-amber-600 text-zinc-900">x</p>`,
    ]) expect(scan(source), source).toEqual([]);
    for (const source of [
      `<p style="color: {outside}">x</p>`,
      `<button onclick={() => el.style.color = outside}>x</button>`,
      `<button onclick={() => el.style.color = x ? '#c46700' : outside}>x</button>`,
      `<button onclick={() => el.style.setProperty('color', x ? '#c46700' : outside)}>x</button>`,
      `<p style="color: {x ? '#c46700' : outside}">x</p>`,
      `<p class="text-amber-{outside}">x</p>`,
      `<script>import { classes } from './outside';</script><p class={classes}>x</p>`,
      `<script>const local = 'text-zinc-900';</script>{#each items as local}<p class={local}>x</p>{/each}`,
    ]) expect(scan(source).some((x) => x.kind === 'unresolved'), source).toBe(true);
    expect(() => scan('<p class={broken>')).toThrow();
  });
  it.each([`{'text'}-amber-600`, `text{'-'}amber-600`, `text-amber{'-600'}`, `text-amber-6{x ? '00' : '01'}`])('detects a split weak class: %s', (value) => {
    expect(scan(`<p class="${value}">x</p>`).some((x) => x.kind === 'weak' || x.kind === 'unresolved')).toBe(true);
  });
});

describe('palette source', () => {
  it('exports a parser for the current five amber overrides', () => {
    expect(typeof (guard as unknown as { parseAmberPalette?: unknown }).parseAmberPalette).toBe('function');
  });
  it('uses the supplied palette instead of a stale hard-coded hex', () => {
    const palette = ['#112233', '#224466', '#335577', '#446688', '#556699'];
    const inspect = guard.inspectSource as unknown as (file: string, source: string, colors: string[]) => ReturnType<typeof guard.inspectSource>;
    expect(inspect('src/example.css', '.x { color: #112233; }', palette).some((x) => x.kind === 'weak')).toBe(true);
    expect(inspect('src/example.css', '.x { color: #c46700; }', palette).some((x) => x.kind === 'weak')).toBe(false);
    for (const [file, build] of [
      ['src/example.svelte', (c: string) => `<p style:color="${c}">x</p>`],
      ['src/example.svelte', (c: string) => `<svg><text fill="${c}">x</text></svg>`],
      ['src/example.svelte', (c: string) => `<p class="text-[${c}]">x</p>`],
      ['src/example.svelte', (c: string) => `<p style="color: {x ? '${c}' : '#111111'}">x</p>`],
      ['src/example.svelte', (c: string) => `<button onclick={() => el.style.color = x ? '${c}' : '#111111'}>x</button>`],
      ['src/example.svelte', (c: string) => `<button onclick={() => el.style.setProperty('color', x ? '${c}' : '#111111')}>x</button>`],
      ['src/example.ts', (c: string) => `const x = { color: '${c}' };`],
      ['src/example.ts', (c: string) => `el.style.color = '${c}';`],
      ['src/example.ts', (c: string) => `el.style.setProperty('color', '${c}');`],
    ] as const) {
      expect(inspect(file, build('#112233'), palette).some((x) => x.kind === 'weak'), file).toBe(true);
      expect(inspect(file, build('#c46700'), palette).some((x) => x.kind === 'weak'), file).toBe(false);
    }
  });
  it('rejects missing and malformed palette overrides', () => {
    const parse = (guard as unknown as { parseAmberPalette: (css: string) => string[] }).parseAmberPalette;
    expect(typeof parse).toBe('function');
    expect(() => parse('--color-amber-300: #112233;')).toThrow();
    expect(() => parse([300,400,500,600,700].map((n) => `--color-amber-${n}: nope;`).join('\n'))).toThrow();
    expect(parse(`@theme {${[300,400,500,600,700].map((n, i) => `--color-amber-${n}: ${colors[i]};`).join('\n')}}`)).toEqual(colors);
    expect(() => parse(`@theme {${[300,400,500,600,700,300].map((n) => `--color-amber-${n}: #112233;`).join('\n')}}`)).toThrow();
    const declarations = [300,400,500,600,700].map((n) => `--color-amber-${n}: #112233;`).join('\n');
    expect(() => parse(`/* ${declarations}`)).toThrow();
    expect(() => parse(`.x { content: '${declarations}'; }`)).toThrow();
    expect(() => parse(`.unrelated { ${declarations} }`)).toThrow();
    expect(() => parse(`@theme reference { ${declarations} }`)).toThrow();
    expect(() => parse(`@theme { ${declarations}`)).toThrow();
    expect(() => parse(`@theme { ${declarations.replaceAll('--color-', 'fake--color-')} }`)).toThrow();
    expect(() => guard.inspectSource('src/example.ts', '', [])).toThrow();
  });
});
