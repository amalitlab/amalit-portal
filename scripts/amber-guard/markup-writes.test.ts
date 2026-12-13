import { describe, expect, it } from 'vitest';
import { inspectSource, parseAmberPalette } from './amber-guard';

const colors = ['#ffd166', '#ffb703', '#fb8500', '#e07600', '#c46700'];
const scan = (source: string) => inspectSource('src/example.svelte', source, colors);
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
  it('fails closed when literal-only class alternatives exceed the bound', () => {
    const extras = Array.from({ length: 7 }, (_, i) => `{x${i} ? 'a' : 'b'}`).join('');
    const source = `<p class="text-amber-6{x ? '00' : '01'} ${extras}">x</p>`;
    expect(scan(source)).toContainEqual({ file: 'src/example.svelte', kind: 'unresolved', signature: `dynamic class @ class="text-amber-6{x ? '00' : '01'} ${extras}"` });
  });
  it.each([
    `<p style="color: {x ? '#c46700' : '#111'}">x</p>`,
    `<button onclick={() => el.style.color = x ? '#c46700' : '#111'}>x</button>`,
    `<button onclick={() => el.style.setProperty('color', x ? '#c46700' : '#111')}>x</button>`,
  ])('reports a weak conditional colour: %s', (source) => {
    expect(scan(source).some((x) => x.kind === 'weak')).toBe(true);
  });
  it('reports dynamic setAttribute style writes', () => {
    expect(scan(`<button onclick={() => el.setAttribute('style', css)}>x</button>`).some((x) => x.kind === 'unresolved')).toBe(true);
  });
  it('reports weak conditional object colours', () => {
    expect(inspectSource('src/example.ts', `const x = { color: flag ? '#c46700' : '#111111' };`, colors).some((x) => x.kind === 'weak')).toBe(true);
    const mixed = inspectSource('src/example.ts', `const x = { color: flag ? '#c46700' : outside };`, colors);
    expect(mixed.some((x) => x.kind === 'weak')).toBe(true);
    expect(mixed.some((x) => x.kind === 'unresolved')).toBe(true);
  });
  it('reports weak template literal branches in style attributes', () => {
    expect(scan('<p style="color: {x ? `#c46700` : \'#111111\'}">x</p>').some((x) => x.kind === 'weak')).toBe(true);
  });
  it('reports static concatenation and padded weak colours in conditional branches', () => {
    for (const source of [
      `<p style="color: {x ? '#c467' + '00' : '#111111'}">x</p>`,
      `<button onclick={() => el.style.color = x ? '#c467' + '00' : '#111111'}>x</button>`,
      `<p style="color: {x ? ' #c46700' : '#111111'}">x</p>`,
    ]) expect(scan(source).some((x) => x.kind === 'weak'), source).toBe(true);
  });
  it('reports both a weak colour branch and its unknown alternative', () => {
    for (const source of [
      `<p style="color: {x ? '#c46700' : outside}">x</p>`,
      `<button onclick={() => el.style.color = x ? '#c46700' : outside}>x</button>`,
      `<button onclick={() => el.style.setProperty('color', x ? '#c46700' : outside)}>x</button>`,
    ]) {
      const findings = scan(source);
      expect(findings.some((x) => x.kind === 'weak'), source).toBe(true);
      expect(findings.some((x) => x.kind === 'unresolved'), source).toBe(true);
    }
  });
  it.each([
    `el.style.color = (x ? '#c46700' : '#111')`,
    `el.style.setProperty('color', (x ? '#c46700' : '#111'))`,
    `el.style.color = x ? '#111' : (y ? '#c46700' : '#222')`,
  ])('reports parenthesized conditional colour writes: %s', (expression) => {
    expect(scan(`<button onclick={() => ${expression}}>x</button>`).some((x) => x.kind === 'weak')).toBe(true);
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
    expect(scan(`<p class="${value}">x</p>`).some((x) => x.kind === 'weak')).toBe(true);
  });
});

describe('palette source', () => {
  it('uses the supplied palette instead of a stale hard-coded hex', () => {
    const palette = ['#112233', '#224466', '#335577', '#446688', '#556699'];
    const inspect = inspectSource;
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
    const parse = parseAmberPalette;
    expect(typeof parse).toBe('function');
    expect(() => parse('--color-amber-300: #112233;')).toThrow();
    expect(() => parse([300,400,500,600,700].map((n) => `--color-amber-${n}: nope;`).join('\n'))).toThrow();
    expect(parse(`@theme {${[300,400,500,600,700].map((n, i) => `--color-amber-${n}: ${colors[i]};`).join('\n')}}`)).toEqual(colors);
    expect(parse(`@theme {${[300,400,500,600,700].map((n, i) => `--color-amber-${n}: ${colors[i]}${i === 4 ? '' : ';'}`).join('\n')}}`)).toEqual(colors);
    expect(() => parse(`@theme {${[300,400,500,600,700,300].map((n) => `--color-amber-${n}: #112233;`).join('\n')}}`)).toThrow();
    const declarations = [300,400,500,600,700].map((n) => `--color-amber-${n}: #112233;`).join('\n');
    expect(() => parse(`/* ${declarations}`)).toThrow();
    expect(() => parse(`.x { content: '${declarations}'; }`)).toThrow();
    expect(() => parse(`.unrelated { ${declarations} }`)).toThrow();
    expect(() => parse(`@theme reference { ${declarations} }`)).toThrow();
    expect(() => parse(`@theme { ${declarations}`)).toThrow();
    expect(() => parse(`@theme { ${declarations.replaceAll('--color-', 'fake--color-')} }`)).toThrow();
    expect(() => inspectSource('src/example.ts', '', [])).toThrow();
  });
  it('rejects adjacent duplicate overrides', () => {
    const parse = parseAmberPalette;
    const declarations = [300,400,500,600,700].map((n, i) => `--color-amber-${n}: ${colors[i]};`).join('\n');
    expect(() => parse(`@theme { ${declarations.replace('--color-amber-300: #ffd166;', '--color-amber-300: #111111; --color-amber-300: #222222;')} }`)).toThrow('found 2');
  });
  it.each(['inline', 'static'])('rejects conflicting %s theme overrides', (modifier) => {
    const parse = parseAmberPalette;
    const declarations = [300,400,500,600,700].map((n, i) => `--color-amber-${n}: ${colors[i]};`).join('\n');
    expect(() => parse(`@theme { ${declarations} } @theme ${modifier} { --color-amber-500: #112233; }`)).toThrow();
  });
});
