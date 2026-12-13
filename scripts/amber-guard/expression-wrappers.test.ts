import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

const scan = (file: string, source: string) => inspectSource(file, source, fixtureColors);
const weak = (file: string, source: string) => scan(file, source).filter((finding) => finding.kind === 'weak');

describe('concatenated style directives', () => {
  it.each([
    "style:color={'#c467' + '00'}",
    "style:color={flag ? '#c467' + '00' : '#111111'}",
    "style:color={flag ? '#111111' : ('#c467' + '00')}",
  ])('reports a static weak colour in %s', (attribute) => {
    expect(weak('src/example.svelte', `<p ${attribute}>x</p>`)).toContainEqual({
      file: 'src/example.svelte', kind: 'weak', signature: `style color @ ${attribute}`,
    });
  });
  it('does not report safe concatenations', () => {
    for (const expression of ["'#1111' + '11'", "flag ? '#1111' + '11' : '#222222'"]) {
      expect(weak('src/example.svelte', `<p style:color={${expression}}>x</p>`), expression).toEqual([]);
    }
  });
  it('retains the unresolved alternative alongside a weak concatenated branch', () => {
    const attribute = "style:color={flag ? '#c467' + '00' : outside}";
    const findings = scan('src/example.svelte', `<p ${attribute}>x</p>`);
    expect(findings).toContainEqual({ file: 'src/example.svelte', kind: 'weak', signature: `style color @ ${attribute}` });
    expect(findings).toContainEqual({ file: 'src/example.svelte', kind: 'unresolved', signature: `dynamic style @ ${attribute}` });
  });
  it('keeps literal directive findings single and uses the supplied palette', () => {
    expect(weak('src/example.svelte', `<p style:color={'#c46700'}>x</p>`)).toHaveLength(1);
    const palette = ['#112233', '#224466', '#335577', '#446688', '#556699'];
    const attribute = "style:color={'#1122' + '33'}";
    expect(inspectSource('src/example.svelte', `<p ${attribute}>x</p>`, palette)).toContainEqual({
      file: 'src/example.svelte', kind: 'weak', signature: `style color @ ${attribute}`,
    });
  });
});

describe('TypeScript wrapped object colours', () => {
  const wrappers = ["'#c46700' as string", "'#c46700' satisfies string", "'#c46700'!"];
  it.each(wrappers)('reports a wrapped object colour in TypeScript: %s', (expression) => {
    const source = `const value = { color: ${expression} };`;
    expect(weak('src/example.ts', source)).toContainEqual({ file: 'src/example.ts', kind: 'weak', signature: `object color @ color: ${expression}` });
  });
  it.each(wrappers)('reports a wrapped object colour in a Svelte markup expression: %s', (expression) => {
    const source = `<script lang="ts"></script><button onclick={() => consume({ color: ${expression} })}>x</button>`;
    expect(weak('src/example.svelte', source)).toContainEqual({ file: 'src/example.svelte', kind: 'weak', signature: `object color @ color: ${expression}` });
  });
  it.each([
    "(flag ? '#c46700' : '#111111') as string",
    "(flag ? '#c46700' : '#111111') satisfies string",
    "(flag ? '#c46700' : '#111111')!",
  ])('reports a conditional object colour under a wrapper: %s', (expression) => {
    for (const [file, source] of [
      ['src/example.ts', `const x = { color: ${expression} };`],
      ['src/example.svelte', `<script lang="ts"></script><button onclick={() => consume({ color: ${expression} })}>x</button>`],
    ]) expect(weak(file, source), file).toContainEqual({ file, kind: 'weak', signature: `object color @ color: ${expression}` });
  });
  it('keeps wrapped unknown branches unresolved and static wrapped branches closed', () => {
    const source = "const x = { color: flag ? ('#c46700' as string) : (outside satisfies string) };";
    const findings = scan('src/example.ts', source);
    expect(findings).toContainEqual({ file: 'src/example.ts', kind: 'weak', signature: "object color @ color: flag ? ('#c46700' as string) : (outside satisfies string)" });
    expect(findings).toContainEqual({ file: 'src/example.ts', kind: 'unresolved', signature: "dynamic object color @ color: flag ? ('#c46700' as string) : (outside satisfies string)" });
    expect(scan('src/example.ts', "const x = { color: '#c46700' as string };").filter((finding) => finding.kind === 'unresolved')).toEqual([]);
    expect(weak('src/example.ts', "const x = { color: '#111111' satisfies string };")).toEqual([]);
  });
  it('resolves wrapped parts inside a static concatenated object colour', () => {
    const expression = "('#c467' as string) + ('00' satisfies string)";
    expect(weak('src/example.ts', `const x = { color: ${expression} };`)).toContainEqual({
      file: 'src/example.ts', kind: 'weak', signature: `object color @ color: ${expression}`,
    });
  });
});
