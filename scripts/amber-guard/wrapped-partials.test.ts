import { describe, expect, it } from 'vitest';
import { inspectSource, type Finding } from './amber-guard';
import { fixtureColors } from './test-palette';

// #3263: parentheses and TypeScript wrappers change nothing at runtime, so a
// partial class under one must not go silent. Every case compares the whole
// finding list, so a duplicate fails it as surely as a missing finding.
const ts = (source: string) => inspectSource('src/example.ts', source, fixtureColors);
const svelte = (source: string) => inspectSource('src/example.svelte', source, fixtureColors);
const partial = (file: 'ts' | 'svelte', line: string): Finding => ({ file: `src/example.${file}`, kind: 'unresolved', signature: `partial text class @ ${line}` });

describe('a partial text class under a wrapper is reported', () => {
  it.each([
    "const x = ('text-amber-' as string) + '600';",
    "const x = ('text-amber-' satisfies string) + '600';",
    "const x = 'text-amber-'! + '600';",
    "const x = ('text-amber-' as string) + shade;",
    "const x = ('text-amber-' as const) + shade;",
    "const x = 'text-amber-'! + shade;",
    "const x = ('text-amber-') + shade;",
  ])('issue row: %s', (source) => {
    expect(ts(source)).toEqual([partial('ts', source)]);
  });

  it.each([
    "const x = (<string>'text-amber-') + shade;",
    "const x = (('text-amber-' as string)!) + shade;",
    "const x = ('p-2 text-amber-' as string) + shade;",
    "const x = ('text-' as string) + shade;",
    "const x = ('text' as string) + shade;",
    "const x = (`text-amber-` as string) + shade;",
    "const x = (`${size} text-amber-`) + shade;",
    "const x = ('p-2 ' + 'text-amber-') + shade;",
    "const x = pad + ('text-amber-' as string) + shade;",
    "use(('text-amber-' as string) + shade);",
    "use('text-amber-' /* a */ + shade);",
  ])('reports it once: %s', (source) => {
    expect(ts(source)).toEqual([partial('ts', source)]);
  });

  it('counts each partial on a line', () => {
    const source = "const x = [('text-amber-' as string) + a, 'text-amber-' + b];";
    expect(ts(source)).toEqual([partial('ts', source), partial('ts', source)]);
  });

  it('quotes the line that holds the literal', () => {
    expect(ts("const x = (\n  'text-amber-' as string\n) + shade;")).toEqual([partial('ts', "'text-amber-' as string")]);
  });

  it.each([
    "<script lang=\"ts\">const x = ('text-amber-' as string) + shade;</script>",
    "<script module lang=\"ts\">export const x = 'text-amber-'! + shade;</script>",
    "<script lang=\"ts\"></script><p title={('text-amber-' satisfies string) + shade}>x</p>",
    "<script lang=\"ts\"></script>{#key 'text-amber-'! + shade}<p>x</p>{/key}",
  ])('reports it in Svelte: %s', (source) => {
    expect(svelte(source)).toEqual([partial('svelte', source)]);
  });
});

describe('the trailing prefix is located and counted by its own span', () => {
  it('counts it beside an earlier partial in the same literal', () => {
    const source = 'use((`text-{placeholder} text-amber-` as string) + shade);';
    expect(ts(source)).toEqual([partial('ts', source), partial('ts', source)]);
  });

  it.each(['\\x74ext-amber-', '\\u0074ext-amber-', '\\u{74}ext-amber-', 't\\x65xt-amber-', 't\\\n\\\next-amber-'])('quotes the line where an escaped prefix starts: %j', (prefix) => {
    const source = 'const x = (`\ntext-slate\n' + prefix + '` as string) + shade;';
    expect(ts(source)).toEqual([partial('ts', source.split('\n')[2])]);
  });

  it('counts a bare text literal once', () => {
    const source = "const x = 'text' + shade;";
    expect(ts(source)).toEqual([partial('ts', source)]);
  });
});

describe('class attributes', () => {
  const line = (expression: string) => `<script lang="ts"></script><p class={${expression}}>x</p>`;
  const dynamic = (expression: string): Finding => ({ file: 'src/example.svelte', kind: 'unresolved', signature: `dynamic class @ class={${expression}}` });

  it('reports a wrapped prefix with a dynamic suffix beside the class finding', () => {
    const expression = "('text-amber-' as string) + shade";
    expect(svelte(line(expression))).toEqual([dynamic(expression), partial('svelte', line(expression))]);
  });

  it.each(["'text-amber-' + '600'", "('text-amber-') + '600'"])('reports a statically resolved concatenation alike: %s', (expression) => {
    expect(svelte(line(expression))).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: `encoded text-amber-600 @ ${expression}` },
      partial('svelte', line(expression)),
    ]);
  });
});

describe('outside a const, parentheses get what the bare form gets', () => {
  it.each(["use('text-amber-' + '600');", "use(('text-amber-') + '600');"])('reports weak and partial for %s', (source) => {
    expect(ts(source)).toEqual([
      { file: 'src/example.ts', kind: 'weak', signature: `encoded text-amber-600 @ ${source.slice(4, -2)}` },
      partial('ts', source),
    ]);
  });
});

describe('what the wrapper read leaves alone', () => {
  it('keeps a parenthesised literal that completes in a const as one weak finding', () => {
    const source = "const x = ('text-amber-') + '600';";
    expect(ts(source)).toEqual([{ file: 'src/example.ts', kind: 'weak', signature: `encoded text-amber-600 @ ('text-amber-') + '600'` }]);
  });

  it.each([
    "const x = ('text-slate-900' as string) + shade;",
    "const x = ('context-' as string) + shade;",
    "const x = ('plain-text' as string) + shade;",
    "const x = ('text-amber- ' as string) + shade;",
    "const x = shade + ('text-amber-' as string);",
    "const x = ('text-amber-' as string);",
    "const x = ('text-') + 'slate-900';",
  ])('reports nothing for %s', (source) => {
    expect(ts(source)).toEqual([]);
  });

  it.each([
    "const x = 'text-amber-' + shade;",
    "const x = `text-amber-${shade}`;",
  ])('reports the bare form once: %s', (source) => {
    expect(ts(source)).toEqual([partial('ts', source)]);
  });
});
