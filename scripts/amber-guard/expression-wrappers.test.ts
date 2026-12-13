import { describe, expect, it } from 'vitest';
import { inspectSource, type Finding } from './amber-guard';
import { fixtureColors } from './test-palette';

// Positive cases compare the whole finding list, so a duplicate or a spurious
// unresolved finding fails them as surely as a missing weak one.
const scan = (file: string, source: string) => inspectSource(file, source, fixtureColors);
const svelte = (source: string) => scan('src/example.svelte', source);
const ts = (source: string) => scan('src/example.ts', source);
const finding = (file: string, kind: Finding['kind'], signature: string) => ({ file: `src/example.${file}`, kind, signature });

describe('concatenated style directives', () => {
  it.each([
    ["style:color={'#c467' + '00'}", "style:color={'#c46700'}"],
    ["style:color={flag ? '#c467' + '00' : '#111111'}", "style:color={flag ? '#c46700' : '#111111'}"],
    ["style:color={flag ? '#111111' : ('#c467' + '00')}", "style:color={flag ? '#111111' : '#c46700'}"],
  ])('reports %s as the one finding its literal form gets', (concatenated, literal) => {
    for (const attribute of [concatenated, literal]) {
      expect(svelte(`<p ${attribute}>x</p>`)).toEqual([finding('svelte', 'weak', `style color @ ${attribute}`)]);
    }
  });
  it.each(["'#1111' + '11'", "flag ? '#1111' + '11' : '#222222'"])('reports nothing for the safe value %s', (expression) => {
    expect(svelte(`<p style:color={${expression}}>x</p>`)).toEqual([]);
  });
  it('retains the unresolved alternative alongside a weak concatenated branch', () => {
    const attribute = "style:color={flag ? '#c467' + '00' : outside}";
    expect(svelte(`<p ${attribute}>x</p>`)).toEqual([
      finding('svelte', 'unresolved', `dynamic style @ ${attribute}`),
      finding('svelte', 'weak', `style color @ ${attribute}`),
    ]);
  });
  it('uses the supplied palette', () => {
    const palette = ['#112233', '#224466', '#335577', '#446688', '#556699'];
    const attribute = "style:color={'#1122' + '33'}";
    expect(inspectSource('src/example.svelte', `<p ${attribute}>x</p>`, palette)).toEqual([finding('svelte', 'weak', `style color @ ${attribute}`)]);
  });
});

describe('TypeScript wrapped object colours', () => {
  const wrappers = ["'#c46700' as string", "'#c46700' satisfies string", "'#c46700'!"];
  it.each(wrappers)('reports a wrapped object colour in TypeScript: %s', (expression) => {
    expect(ts(`const value = { color: ${expression} };`)).toEqual([finding('ts', 'weak', `object color @ color: ${expression}`)]);
  });
  it.each(wrappers)('reports a wrapped object colour in a Svelte markup expression: %s', (expression) => {
    const source = `<script lang="ts"></script><button onclick={() => consume({ color: ${expression} })}>x</button>`;
    expect(svelte(source)).toEqual([finding('svelte', 'weak', `object color @ color: ${expression}`)]);
  });
  it.each([
    '<h1>t</h1>\n\n<script lang="ts">\n  const value = { color: \'#c46700\' as string };\n</script>',
    '<script module lang="ts">\n  export const first = 1;\n</script>\n<script lang="ts">\n  const value = { color: \'#c46700\' as string };\n</script>',
  ])('quotes the property from a script that does not start the file: %s', (source) => {
    expect(svelte(source)).toEqual([finding('svelte', 'weak', "object color @ color: '#c46700' as string")]);
  });
  it.each([
    "(flag ? '#c46700' : '#111111') as string",
    "(flag ? '#c46700' : '#111111') satisfies string",
    "(flag ? '#c46700' : '#111111')!",
  ])('reports a conditional object colour under a wrapper: %s', (expression) => {
    expect(ts(`const x = { color: ${expression} };`)).toEqual([finding('ts', 'weak', `object color @ color: ${expression}`)]);
    expect(svelte(`<script lang="ts"></script><button onclick={() => consume({ color: ${expression} })}>x</button>`))
      .toEqual([finding('svelte', 'weak', `object color @ color: ${expression}`)]);
  });
  it.each([
    "flag ? ('#c46700' as string) : '#111111'",
    "flag ? '#111111' : ('#c46700' satisfies string)",
    "(flag ? ('#c46700' as string) : '#111111')!",
  ])('keeps a conditional with a wrapped branch closed: %s', (expression) => {
    expect(ts(`const x = { color: ${expression} };`)).toEqual([finding('ts', 'weak', `object color @ color: ${expression}`)]);
  });
  it.each([
    "('#c467' as string) + ('00' satisfies string)",
    "(('#c467' as string) + '00')!",
  ])('resolves wrapped parts of a concatenation and keeps it closed: %s', (expression) => {
    expect(ts(`const x = { color: ${expression} };`)).toEqual([finding('ts', 'weak', `object color @ color: ${expression}`)]);
  });
  // A template with a substitution is never treated as closed, wrapped or not,
  // so both spellings carry the unresolved finding as well.
  it.each(["`#c467${'00' as string}`", "`#c467${'00'}`"])('resolves a template span: %s', (expression) => {
    expect(ts(`const x = { color: ${expression} };`)).toEqual([
      finding('ts', 'weak', `object color @ color: ${expression}`),
      finding('ts', 'unresolved', `dynamic object color @ color: ${expression}`),
    ]);
  });
  it('keeps wrapped unknown branches unresolved and static wrapped branches closed', () => {
    const expression = "flag ? ('#c46700' as string) : (outside satisfies string)";
    expect(ts(`const x = { color: ${expression} };`)).toEqual([
      finding('ts', 'weak', `object color @ color: ${expression}`),
      finding('ts', 'unresolved', `dynamic object color @ color: ${expression}`),
    ]);
    expect(ts("const x = { color: '#111111' satisfies string };")).toEqual([]);
  });
});

describe('type wrappers are read for object colours only', () => {
  it.each([
    ['dynamic style color', "el.style.color = '#c46700' as string"],
    ['dynamic style color', "el.style.color = flag ? ('#c46700' as string) : '#111111'"],
    ['dynamic style property', "el.style.setProperty('color', '#c46700' as string)"],
  ])('leaves a script colour write unresolved: %s, %s', (label, statement) => {
    expect(ts(`${statement};`)).toEqual([finding('ts', 'unresolved', `${label} @ ${statement}`)]);
  });
  // The values are safe on purpose: reading the wrapper would close the write,
  // and the one unresolved finding would be gone.
  it.each([
    ['dynamic cssText', "el.style.cssText = 'color: #111111' as string"],
    ['dynamic className', "el.className = 'text-slate-900' as string"],
    ['dynamic classList', "el.classList.add('text-slate-900' satisfies string)"],
    ['dynamic setAttribute', "el.setAttribute('class', 'text-slate-900'!)"],
  ])('leaves a script class or style write unresolved: %s, %s', (label, statement) => {
    expect(ts(`${statement};`)).toEqual([finding('ts', 'unresolved', `${label} @ ${statement}`)]);
  });
  it('does not read a wrapper inside a class template', () => {
    const source = "const x = `text-amber-${'600' as string}`;";
    expect(ts(source)).toEqual([finding('ts', 'unresolved', `partial text class @ ${source}`)]);
  });
});
