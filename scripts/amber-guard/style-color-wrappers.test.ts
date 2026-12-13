/**
 * #3244: a TypeScript wrapper (`as`, `satisfies`, `!`) on a `style:color`
 * expression must report what the unwrapped value reports. A closed wrapped weak
 * value is weak with no unresolved beside it; a closed safe value reports
 * neither; an unknown alternative stays unresolved.
 */
import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

const FILE = 'src/example.svelte';
const scan = (source: string) => inspectSource(FILE, source, fixtureColors);
const markup = (expression: string) => `<script lang="ts"></script><p style:color={${expression}}>x</p>`;
const directive = (expression: string) => `style:color={${expression}}`;
const weakOf = (expression: string) => ({ file: FILE, kind: 'weak', signature: `style color @ ${directive(expression)}` });
const unresolvedOf = (expression: string) => ({ file: FILE, kind: 'unresolved', signature: `dynamic style @ ${directive(expression)}` });

// One wrapper per describe, so removing one guard fails only its own tests.
const wrappers: Array<[string, (value: string) => string]> = [
  ['as', (value) => `${value} as string`],
  ['satisfies', (value) => `${value} satisfies string`],
  ['non-null', (value) => `${value}!`],
];

describe.each(wrappers)('style:color with a %s wrapper', (_name, wrap) => {
  const LITERAL = "'#c46700'";
  const CONCAT = "('#c467' + '00')";

  it('a wrapped weak literal reports the same single weak finding and no unresolved', () => {
    const expression = wrap(LITERAL);
    expect(scan(markup(expression))).toEqual([weakOf(expression)]);
    expect(scan(markup(LITERAL))).toEqual([weakOf(LITERAL)]);
  });
  it('a wrapped weak concatenation reports weak, not unresolved only', () => {
    const expression = wrap(CONCAT);
    expect(scan(markup(expression))).toEqual([weakOf(expression)]);
    expect(scan(markup(CONCAT))).toEqual([weakOf(CONCAT)]);
  });
  it('a wrapped safe value reports neither', () => {
    expect(scan(markup(wrap("'#111111'")))).toEqual([]);
    expect(scan(markup(wrap("('#1111' + '11')")))).toEqual([]);
  });
  it('a wrapped weak conditional branch reports weak', () => {
    const expression = `flag ? ${wrap(CONCAT)} : '#111111'`;
    expect(scan(markup(expression))).toEqual([weakOf(expression)]);
  });
  it('a fully closed conditional adds no spurious unresolved', () => {
    expect(scan(markup(`flag ? ${wrap("'#111111'")} : ${wrap("'#222222'")}`))).toEqual([]);
  });
  it('an unknown alternative stays unresolved beside a weak wrapped branch', () => {
    const expression = `flag ? ${wrap(CONCAT)} : outside`;
    expect(scan(markup(expression))).toHaveLength(2);
    expect(scan(markup(expression))).toEqual(expect.arrayContaining([weakOf(expression), unresolvedOf(expression)]));
  });
  it('an unknown wrapped value stays unresolved only', () => {
    const expression = wrap('outside');
    expect(scan(markup(expression))).toEqual([unresolvedOf(expression)]);
  });
  it('nested and parenthesized wrappers behave like one', () => {
    const nested = wrap(`(${wrap(CONCAT)})`);
    expect(scan(markup(nested))).toEqual([weakOf(nested)]);
    const safe = wrap(`(${wrap("('#1111' + '11')")})`);
    expect(scan(markup(safe))).toEqual([]);
  });
  it('a wrapper around a whole conditional looks through to its branches', () => {
    const weakExpression = wrap(`(flag ? ${CONCAT} : '#111111')`);
    expect(scan(markup(weakExpression))).toEqual([weakOf(weakExpression)]);
    expect(scan(markup(wrap("(flag ? '#111111' : '#222222')")))).toEqual([]);
  });
  it.each(['||', '&&', '??'])('a wrapped weak concatenation under %s is weak, never clean', (operator) => {
    const left = wrap(CONCAT);
    const onLeft = `${left} ${operator} '#111111'`;
    expect(scan(markup(onLeft))).toEqual([weakOf(onLeft)]);
    const onRight = `'#222222' ${operator} ${left}`;
    expect(scan(markup(onRight))).toEqual([weakOf(onRight)]);
    expect(scan(markup(`${wrap("('#1111' + '11')")} ${operator} '#222222'`))).toEqual([]);
  });
  it('counts a wrapped weak value once', () => {
    const expression = wrap("flag ? '#c46700' : '#c467' + '00'");
    expect(scan(markup(expression)).filter((finding) => finding.kind === 'weak')).toHaveLength(1);
  });
});

describe('style:color logical expressions without a wrapper', () => {
  it.each(['||', '&&', '??'])('an unwrapped weak concatenation under %s is weak', (operator) => {
    const expression = `('#c467' + '00') ${operator} '#111111'`;
    expect(scan(markup(expression))).toEqual([weakOf(expression)]);
  });
});

describe('style:color wrappers use the supplied palette', () => {
  it('a retuned palette flags its own colour and releases the old one', () => {
    const retuned = ['#010203', '#020304', '#030405', '#040506', '#050607'];
    const run = (expression: string) => inspectSource(FILE, markup(expression), retuned);
    expect(run("('#0102' + '03') as string")).toEqual([weakOf("('#0102' + '03') as string")]);
    expect(run("('#c467' + '00') as string")).toEqual([]);
  });
});

describe('style:color wrapper scope', () => {
  it('leaves a wrapped expression in a style attribute as it was (#3244 covers directives only)', () => {
    const kinds = (source: string) => scan(source).map((finding) => finding.kind);
    expect(kinds(`<script lang="ts"></script><p style="color: {('#c467' + '00') as string}">x</p>`)).toEqual(['unresolved']);
  });
});
