import { describe, expect, it } from 'vitest';
import { validateFindings, type Exception } from './amber-guard';
import { inspectSource } from './test-palette';

const file = 'src/support.svelte';
const child = '<span class="text-amber-700">A</span>';
const anchor = '<div class="bg-amber-50">';
const source = `${anchor}\n${child}\n</div>`;
const support = { theme: 'light', ancestorStartTag: anchor, backgroundClass: 'bg-amber-50' } as const;
const findings = (input: string, name = file) => inspectSource(name, input);
const exception = { ...findings(source)[0], reason: 'Existing contrast context', support } as Exception;
const check = (input: string, exceptions: Exception[] = [exception], name = file) => validateFindings(findings(input, name), exceptions);

describe('ancestor support anchors', () => {
  it('accepts a unique static ancestor and keeps unrelated edits independent', () => {
    expect(check(source)).toEqual([]);
    expect(check(`${source}\n<p>unrelated</p>`)).toEqual([]);
  });
  it('fails when support changes, moves, or the theme is unsupported', () => {
    expect(check(source.replace('bg-amber-50', 'bg-white'))).not.toEqual([]);
    expect(check(source, [{ ...exception, support: { ...support, backgroundClass: 'bg-amber-100' } }])).not.toEqual([]);
    expect(check(source.replace(anchor, '<section class="bg-amber-50">').replace('</div>', '</section>'))).not.toEqual([]);
    expect(check(`${anchor}</div>\n${child}`)).not.toEqual([]);
    expect(check(source, [{ ...exception, support: { ...support, theme: 'dark' } } as unknown as Exception])).not.toEqual([]);
  });
  it('refuses duplicated anchors, duplicated findings and reuse of one occurrence', () => {
    expect(check(`${anchor}</div>\n${source}`)).not.toEqual([]);
    const duplicateChildren = `${anchor}\n${child}\n${child}\n</div>`;
    expect(check(duplicateChildren)).not.toEqual([]);
    const ordinary = { ...exception }; delete ordinary.support;
    expect(check(duplicateChildren, [exception, ordinary])).not.toEqual([]);
    expect(check(source, [exception, exception])).not.toEqual([]);
    expect(check(source, [{ ...exception, count: 2 }])).not.toEqual([]);
  });
  it('selects a distinct nested ancestor only when it is actually a parent', () => {
    const nested = `<section class="bg-amber-100">\n${source}\n</section>`;
    expect(check(nested)).toEqual([]);
    const sibling = `${anchor}</div>\n<section>${child}</section>`;
    expect(check(sibling)).not.toEqual([]);
  });
  it('rejects dynamic, dark-prefixed and unsupported-file anchors', () => {
    const dynamic = '<div class={"bg-amber-50"}>\n' + child + '\n</div>';
    expect(check(dynamic, [{ ...exception, support: { ...support, ancestorStartTag: '<div class={"bg-amber-50"}>' } } as Exception])).not.toEqual([]);
    const dark = source.replace('bg-amber-50', 'dark:bg-amber-50');
    expect(check(dark, [{ ...exception, support: { ...support, ancestorStartTag: '<div class="dark:bg-amber-50">', backgroundClass: 'dark:bg-amber-50' } } as Exception])).not.toEqual([]);
    expect(check(source, [{ ...exception, file: 'src/support.html' }], 'src/support.html')).not.toEqual([]);
  });
});

describe('physical occurrence accounting', () => {
  it('reserves the anchored occurrence even when the ordinary exception comes first', () => {
    const both = `${anchor}\n${child}\n</div>\n<section>\n${child}\n</section>`;
    const ordinary = { ...exception }; delete ordinary.support;
    expect(check(both, [ordinary, exception])).toEqual([]);
    expect(check(both, [exception, ordinary])).toEqual([]);
    expect(check(both, [exception])).not.toEqual([]);
  });
  it('keeps uniquely named nested anchors independent', () => {
    const outer = '<section class="bg-amber-100">';
    const nested = `${outer}\n${anchor}\n${child}\n</div>\n</section>`;
    const other = { ...exception, support: { theme: 'light', ancestorStartTag: outer, backgroundClass: 'bg-amber-100' } } as Exception;
    expect(check(nested, [other])).toEqual([]);
    expect(check(nested, [exception, other])).not.toEqual([]);
  });
  it('consumes distinct physical occurrences under distinct anchors', () => {
    const otherTag = '<section class="bg-amber-100">';
    const two = `${anchor}\n${child}\n</div>\n${otherTag}\n${child}\n</section>`;
    const other = { ...exception, support: { theme: 'light', ancestorStartTag: otherTag, backgroundClass: 'bg-amber-100' } } as Exception;
    expect(check(two, [exception, other])).toEqual([]);
  });
  it('rejects a matching tag in a conditional path as ambiguous or unsupported', () => {
    expect(check(`${source}\n{#if show}${anchor}</div>{/if}`)).not.toEqual([]);
    expect(check(`{#if show}${source}{/if}`)).not.toEqual([]);
  });
  it('rejects cloned or forged findings that do not carry collector evidence', () => {
    const cloned = findings(source).map((finding) => ({ ...finding }));
    expect(validateFindings(cloned, [exception])).not.toEqual([]);
  });
  it('also anchors a real static inline colour finding', () => {
    const content = `${anchor}\n<span style="color: #c46700">A</span>\n</div>`;
    const found = findings(content);
    const entry = { ...found.find((item) => item.kind === 'weak')!, reason: 'Existing contrast context', support } as Exception;
    expect(validateFindings(found, [entry])).toEqual([]);
    expect(validateFindings(findings(content.replace(anchor, '<div class="bg-white">')), [entry])).not.toEqual([]);
  });
  it('cannot attach support to unresolved findings or invalid counts', () => {
    const unresolved = { ...exception, kind: 'unresolved' } as Exception;
    expect(check(source, [unresolved])).not.toEqual([]);
    for (const count of [0, -1, 2, 1.5]) expect(check(source, [{ ...exception, count }])).not.toEqual([]);
  });
});

describe('unproven duplicate descendants', () => {
  it.each([`{#if show}${child}{/if}`, `<Foo>${child}</Foo>`])('does not let an ordinary exception hide an unproven duplicate %s', (extra) => {
    const input = `${anchor}${child}${extra}</div>`;
    const found = findings(input);
    expect(found.filter((item) => item.kind === 'weak')).toHaveLength(2);
    const entry = { ...found[0], reason: 'Existing fixture', support } as Exception;
    const ordinary = { ...entry }; delete ordinary.support;
    expect(validateFindings(found, [entry, ordinary])).not.toEqual([]);
  });
});
