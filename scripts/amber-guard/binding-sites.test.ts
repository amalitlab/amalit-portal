import { describe, expect, it } from 'vitest';
import { compile } from 'svelte/compiler';
import { inspectSource, type Finding } from './amber-guard';
import { fixtureColors } from './test-palette';

// #3274: await patterns, computed pattern keys, `let:` patterns and declaration
// tags are compiled into the output, so a colour written there must be read.
// Every case compares the whole finding list: a duplicate fails it too.
// Each scanned source is compiled first, so the parser alone cannot admit an impossible form.
const scan = (source: string) => {
  compile(source, { generate: false });
  return inspectSource('src/example.svelte', source, fixtureColors);
};
const weak = (signature: string): Finding => ({ file: 'src/example.svelte', kind: 'weak', signature });
const unresolved = (signature: string): Finding => ({ file: 'src/example.svelte', kind: 'unresolved', signature });
const OBJ = "{ color: '#c46700' }";
const OBJ_SIG = "object color @ color: '#c46700'";
const OPEN = "{ color: flag ? '#c46700' : outside }";
const OPEN_SIG = "object color @ color: flag ? '#c46700' : outside";
const SAFE = "{ color: '#111111' }";

type Site = [name: string, render: (value: string) => string];
const awaitSites: Site[] = [
  ['await then shorthand default', (v) => `{#await p then { a = ${v} }}<p>{a}</p>{/await}`],
  ['await then block default', (v) => `{#await p}w{:then [a = ${v}]}<p>{a}</p>{/await}`],
  ['await catch shorthand default', (v) => `{#await p catch { a = ${v} }}<p>{a}</p>{/await}`],
  ['await catch block default', (v) => `{#await p}w{:catch { b: [a = ${v}] }}<p>{a}</p>{/await}`],
];
const keySites: Site[] = [
  ['each computed key', (v) => `{#each items as { [(${v}, 'k')]: a }}<p>{a}</p>{/each}`],
  ['snippet computed key', (v) => `{#snippet row({ [(${v}, 'k')]: a })}<p>{a}</p>{/snippet}`],
  ['await then computed key', (v) => `{#await p then { [(${v}, 'k')]: a }}<p>{a}</p>{/await}`],
  ['await catch computed key', (v) => `{#await p}w{:catch { [(${v}, 'k')]: a }}<p>{a}</p>{/await}`],
  ['nested computed key', (v) => `{#each items as [{ b: { [(${v}, 'k')]: a } }]}<p>{a}</p>{/each}`],
];
// A shorthand default, `let:item={{ a = … }}`, is a Svelte parse error.
const letSites: Site[] = [
  ['let on a component', (v) => `<C let:item={{ b: a = ${v} }}><p>{a}</p></C>`],
  ['let on a self-closing component', (v) => `<C let:item={{ b: a = ${v} }} />`],
  ['let array pattern', (v) => `<C let:item={[a = ${v}]}><p>{a}</p></C>`],
  ['let array hole and rest', (v) => `<C let:item={[, ...[a = ${v}]]}><p>{a}</p></C>`],
  ['let object rest', (v) => `<C let:item={{ b: a = ${v}, ...rest }}><p>{a}{rest}</p></C>`],
  ['let nested pattern default', (v) => `<C let:item={{ b: { c: a } = ${v} }}><p>{a}</p></C>`],
  ['let on svelte:fragment', (v) => `<C><svelte:fragment let:item={{ b: a = ${v} }}><p>{a}</p></svelte:fragment></C>`],
  ['let on a slotted element', (v) => `<C><div slot="s" let:item={{ b: a = ${v} }}>{a}</div></C>`],
  ['let computed key', (v) => `<C let:item={{ [(${v}, 'k')]: a }}><p>{a}</p></C>`],
];
const declarationSites: Site[] = [
  ['const declaration tag', (v) => `{#if flag}{const value = ${v}}<p>{value}</p>{/if}`],
  ['let declaration tag', (v) => `{#if flag}{let value = ${v}}<p>{value}</p>{/if}`],
  ['second declarator', (v) => `{#if flag}{const a = 1, value = ${v}}<p>{a}{value}</p>{/if}`],
  ['declaration pattern default', (v) => `{#if flag}{const { a = ${v} } = source}<p>{a}</p>{/if}`],
  ['declaration computed key', (v) => `{#if flag}{const { [(${v}, 'k')]: a } = source}<p>{a}</p>{/if}`],
];
const sites = [...awaitSites, ...keySites, ...letSites, ...declarationSites];

describe.each(sites)('%s', (_name, render) => {
  it('reports the write exactly once', () => {
    expect(scan(render(OBJ))).toEqual([weak(OBJ_SIG)]);
  });
  it('keeps the unknown alternative exactly once', () => {
    expect(scan(render(OPEN))).toEqual([weak(OPEN_SIG), unresolved(`dynamic ${OPEN_SIG}`)]);
  });
  it('stays clean for a safe literal', () => {
    expect(scan(render(SAFE))).toEqual([]);
  });
});

describe('the other write spellings', () => {
  const spellings: Site[] = [
    ['await value', (v) => `{#await p then { a = () => ${v} }}<p>{a}</p>{/await}`],
    ['let', (v) => `<C let:item={{ b: a = () => ${v} }}><p>{a}</p></C>`],
    ['declaration tag', (v) => `{#if flag}{const a = () => ${v}}<p>{a}</p>{/if}`],
  ];
  it.each(spellings)('reads style writes in %s', (_name, render) => {
    const colour = render("(el.style.color = '#c46700')");
    expect(scan(colour)).toEqual([weak("style color @ el.style.color = '#c46700'")]);
    const css = render('(el.style.cssText = value)');
    expect(scan(css)).toEqual([unresolved('dynamic cssText @ el.style.cssText = value')]);
  });
});

// Like each and snippet pattern defaults, these sites get the colour read only.
describe('the read at a pattern site stays colour-only', () => {
  it.each([
    '<C let:item={{ b: a = () => el.classList.add(cls) }}><p>{a}</p></C>',
    '{#await p then { a = () => el.classList.add(cls) }}<p>{a}</p>{/await}',
    "{#each items as { [(el.classList.add(cls), 'k')]: a }}<p>{a}</p>{/each}",
  ])('leaves a class write alone in %s', (source) => {
    expect(scan(source)).toEqual([]);
  });
});

describe('a binding is not a write', () => {
  it.each([
    '<C let:item><p>{item}</p></C>',
    '<C let:item={x}><p>{x}</p></C>',
    '<C let:item={{ color }}><p>{color}</p></C>',
    '<C let:item={{ color: c }}><p>{c}</p></C>',
    "<C let:item={{ color: c = '#c46700' }}><p>{c}</p></C>",
    "{#await p then { color: c = '#c46700' }}<p>{c}</p>{/await}",
    '{#await p then { color }}<p>{color}</p>{/await}',
    // A plain key that is a reserved word is not handed to the script parser.
    '{#each items as { default: a, class: c }}<p>{a}{c}</p>{/each}',
  ])('reports nothing for %s', (source) => {
    expect(scan(source)).toEqual([]);
  });
});

describe('a declaration tag is read like {@const}', () => {
  const source = (tag: string, value: string) => `{#if flag}{${tag} value = ${value}}<p>{value}</p>{/if}`;
  it.each<[value: string, expected: (tag: string) => Finding[]]>([
    ['el.classList.add(cls)', () => [unresolved('dynamic classList @ el.classList.add(cls)')]],
    [OBJ, () => [weak(OBJ_SIG)]],
    ["'text-amber-' + shade", (tag) => [unresolved(`partial text class @ ${source(tag, "'text-amber-' + shade")}`)]],
    ["'text-amber-600'", (tag) => [weak(`text-amber-600 @ ${source(tag, "'text-amber-600'")}`)]],
  ])('%s', (value, expected) => {
    for (const tag of ['@const', 'const']) expect(scan(source(tag, value)), tag).toEqual(expected(tag));
  });
});
