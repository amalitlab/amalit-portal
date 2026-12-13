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
  it('normalizes a multiline static opening tag before matching', () => {
    const input = `<div\n  class="bg-amber-50">\n${child}\n</div>`;
    expect(check(input)).toEqual([]);
  });
  it('fails when support changes, moves, or the theme is unsupported', () => {
    expect(check(source.replace('bg-amber-50', 'bg-white'))).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(source, [{ ...exception, support: { ...support, backgroundClass: 'bg-amber-100' } }])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(source.replace(anchor, '<section class="bg-amber-50">').replace('</div>', '</section>'))).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(`${anchor}</div>\n${child}`)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(source, [{ ...exception, support: { ...support, theme: 'dark' } } as unknown as Exception])).toContainEqual(expect.stringContaining('Invalid support anchor'));
  });
  it('refuses duplicated anchors, duplicated findings and reuse of one occurrence', () => {
    expect(check(`${anchor}</div>\n${source}`)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    const duplicateChildren = `${anchor}\n${child}\n${child}\n</div>`;
    expect(check(duplicateChildren)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    const ordinary = { ...exception }; delete ordinary.support;
    expect(check(duplicateChildren, [exception, ordinary])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(source, [exception, exception])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(source, [{ ...exception, count: 2 }])).toContainEqual(expect.stringContaining('Invalid support anchor'));
  });
  it('selects a distinct nested ancestor only when it is actually a parent', () => {
    const nested = `<section class="bg-amber-100">\n${source}\n</section>`;
    expect(check(nested)).toEqual([]);
    const sibling = `${anchor}</div>\n<section>${child}</section>`;
    expect(check(sibling)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it('rejects dynamic, dark-prefixed and unsupported-file anchors', () => {
    const dynamic = '<div class={"bg-amber-50"}>\n' + child + '\n</div>';
    expect(check(dynamic, [{ ...exception, support: { ...support, ancestorStartTag: '<div class={"bg-amber-50"}>' } } as Exception])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    const dark = source.replace('bg-amber-50', 'dark:bg-amber-50');
    expect(check(dark, [{ ...exception, support: { ...support, ancestorStartTag: '<div class="dark:bg-amber-50">', backgroundClass: 'dark:bg-amber-50' } } as Exception])).toContainEqual(expect.stringContaining('Invalid support anchor'));
    expect(check(source, [{ ...exception, file: 'src/support.html' }], 'src/support.html')).toContainEqual(expect.stringContaining('Invalid support anchor'));
  });
});

describe('physical occurrence accounting', () => {
  it('reserves the anchored occurrence even when the ordinary exception comes first', () => {
    const both = `${anchor}\n${child}\n</div>\n<section>\n${child}\n</section>`;
    const ordinary = { ...exception }; delete ordinary.support;
    expect(check(both, [ordinary, exception])).toEqual([]);
    expect(check(both, [exception, ordinary])).toEqual([]);
    expect(check(both, [exception])).toContainEqual(expect.stringContaining('Unreviewed'));
  });
  it('keeps uniquely named nested anchors independent', () => {
    const outer = '<section class="bg-amber-100">';
    const nested = `${outer}\n${anchor}\n${child}\n</div>\n</section>`;
    const other = { ...exception, support: { theme: 'light', ancestorStartTag: outer, backgroundClass: 'bg-amber-100' } } as Exception;
    expect(check(nested, [exception])).toEqual([]);
    expect(check(nested, [other])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(nested, [exception, other])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it('consumes distinct physical occurrences under distinct anchors', () => {
    const otherTag = '<section class="bg-amber-100">';
    const two = `${anchor}\n${child}\n</div>\n${otherTag}\n${child}\n</section>`;
    const other = { ...exception, support: { theme: 'light', ancestorStartTag: otherTag, backgroundClass: 'bg-amber-100' } } as Exception;
    expect(check(two, [exception, other])).toEqual([]);
  });
  it('rejects a matching tag in a conditional path as ambiguous or unsupported', () => {
    expect(check(`${source}\n{#if show}${anchor}</div>{/if}`)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(`{#if show}${source}{/if}`)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it('rejects an unlocatable same-key occurrence even if an ordinary exception could consume it', () => {
    const found = findings(source);
    const unlocated = { ...found[0] };
    const ordinary = { ...exception }; delete ordinary.support;
    expect(validateFindings([found[0], unlocated], [exception, ordinary])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it('diagnoses missing reasons and malformed support fields', () => {
    expect(check(source, [{ ...exception, reason: '' }])).toContainEqual(expect.stringContaining('Missing reason'));
    for (const bad of [null, {}, { theme: 'light', ancestorStartTag: anchor }, { ...support, theme: 'dark' }]) {
      expect(check(source, [{ ...exception, support: bad } as unknown as Exception])).toContainEqual(expect.stringContaining('Invalid support anchor'));
    }
  });
  it('rejects cloned or forged findings that do not carry collector evidence', () => {
    const cloned = findings(source).map((finding) => ({ ...finding }));
    expect(validateFindings(cloned, [exception])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it('also anchors a real static inline colour finding', () => {
    const content = `${anchor}\n<span style="color: #c46700">A</span>\n</div>`;
    const found = findings(content);
    const entry = { ...found.find((item) => item.kind === 'weak')!, reason: 'Existing contrast context', support } as Exception;
    expect(validateFindings(found, [entry])).toEqual([]);
    expect(validateFindings(findings(content.replace(anchor, '<div class="bg-white">')), [entry])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it('anchors static SVG text fills and refuses dynamic style directives', () => {
    const svg = `${anchor}\n<svg><text fill="#c46700">A</text></svg>\n</div>`;
    const found = findings(svg);
    const entry = { ...found.find((item) => item.signature.startsWith('fill @'))!, reason: 'Existing fixture', support } as Exception;
    expect(validateFindings(found, [entry])).toEqual([]);
    const dynamic = `${anchor}\n<span style:color={'#c46700'}>A</span>\n</div>`;
    const other = findings(dynamic);
    const directive = { ...other.find((item) => item.signature.startsWith('style color @'))!, reason: 'Existing fixture', support } as Exception;
    expect(validateFindings(other, [directive])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it('cannot attach support to unresolved findings or invalid counts', () => {
    const unresolved = { ...exception, kind: 'unresolved' } as Exception;
    expect(check(source, [unresolved])).toContainEqual(expect.stringContaining('Invalid support anchor'));
    for (const count of [0, -1, 2, 1.5]) expect(check(source, [{ ...exception, count }])).toContainEqual(expect.stringContaining('Invalid support anchor'));
  });
});

describe('unproven duplicate descendants', () => {
  it.each([`{#if show}${child}{/if}`, `<Foo>${child}</Foo>`])('does not let an ordinary exception hide an unproven duplicate %s', (extra) => {
    const input = `${anchor}${child}${extra}</div>`;
    const found = findings(input);
    expect(found.filter((item) => item.kind === 'weak')).toHaveLength(2);
    const entry = { ...found[0], reason: 'Existing fixture', support } as Exception;
    const ordinary = { ...entry }; delete ordinary.support;
    expect(validateFindings(found, [entry, ordinary])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
});

describe('intervening backgrounds', () => {
  it('refuses a nearer background while preserving neutral descendants', () => {
    const withBackground = `${anchor}\n<div class="bg-slate-900">\n${child}\n</div>\n</div>`;
    const neutral = withBackground.replace('bg-slate-900', 'rounded');
    expect(check(withBackground)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(neutral)).toEqual([]);
  });
  it('refuses a direct descendant background or inline background style', () => {
    const ownClass = `${anchor}\n<span class="text-amber-700 bg-black">A</span>\n</div>`;
    const found = findings(ownClass);
    const entry = { ...found.find((item) => item.kind === 'weak')!, reason: 'Existing fixture', support } as Exception;
    expect(validateFindings(found, [entry])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    const inline = `${anchor}\n<div style="background: #000">\n${child}\n</div>\n</div>`;
    expect(check(inline)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    expect(check(inline.replace('background: #000', '/* comment */ background-color: #000'))).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
});

describe('ambiguous backgrounds on an anchor', () => {
  it('refuses competing background classes and inline backgrounds', () => {
    for (const opening of ['<div class="bg-amber-50 bg-black">', '<div class="bg-amber-50 hover:bg-black">', '<div class="bg-amber-50" style="background: black">']) {
      const input = `${opening}\n${child}\n</div>`;
      expect(check(input, [{ ...exception, support: { ...support, ancestorStartTag: opening } }])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
    }
  });
});

describe('static anchor enforcement', () => {
  it('rejects a dynamic event attribute even when the background class is literal', () => {
    const opening = '<div class="bg-amber-50" onclick={handle}>';
    const input = `${opening}\n${child}\n</div>`;
    const entry = { ...exception, support: { ...support, ancestorStartTag: opening } };
    expect(check(input, [entry])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
});

describe('supported light background classes', () => {
  it.each(['bg-white', 'bg-amber-50', 'bg-amber-100'])('accepts the documented class %s', (backgroundClass) => {
    const opening = `<div class="${backgroundClass}">`;
    const input = `${opening}\n${child}\n</div>`;
    const entry = { ...exception, support: { ...support, ancestorStartTag: opening, backgroundClass } };
    expect(check(input, [entry])).toEqual([]);
  });
  it.each(['bg-cover', 'bg-transparent', 'bg-none', 'bg-amber-700', 'bg-amber-50/0', 'dark:bg-amber-50'])('refuses unsupported class %s', (backgroundClass) => {
    const opening = `<div class="${backgroundClass}">`;
    const input = `${opening}\n${child}\n</div>`;
    const entry = { ...exception, support: { ...support, ancestorStartTag: opening, backgroundClass } };
    expect(check(input, [entry])).toContainEqual(expect.stringContaining('Invalid support anchor'));
  });
});

describe('important and arbitrary background utilities', () => {
  it.each(['!bg-black', 'dark:!bg-black', '[background:black]', '[background-color:black]', 'hover:![background:black]'])('refuses %s on a nearer descendant', (token) => {
    const input = `${anchor}\n<div class="${token}">\n${child}\n</div>\n</div>`;
    expect(check(input)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it.each(['!bg-black', 'dark:!bg-black', '[background:black]', '[background-color:black]', 'hover:![background:black]'])('refuses %s as a competing anchor class', (token) => {
    const opening = `<div class="bg-amber-50 ${token}">`;
    const input = `${opening}\n${child}\n</div>`;
    expect(check(input, [{ ...exception, support: { ...support, ancestorStartTag: opening } }])).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
});

describe('the finding element subtree', () => {
  const checkContents = (contents: string) => {
    const input = `${anchor}\n<div class="text-amber-700">${contents}</div>\n</div>`;
    const found = findings(input);
    const entry = { ...found.find((item) => item.kind === 'weak')!, reason: 'Existing fixture', support } as Exception;
    return validateFindings(found, [entry]);
  };
  it.each([
    '<div class="bg-slate-900">A</div>',
    '<section><div class="bg-slate-900">A</div></section>',
    '<span style="background: black">A</span>',
    '<span class="dark:!bg-black">A</span>',
    '<span class="[background-color:black]">A</span>',
    '{@html value}',
    '<Component/>',
    '{#if flag}<span>A</span>{/if}',
    '<span onclick={handler}>A</span>',
  ])('refuses background or unprovable subtree %s', (contents) => {
    expect(checkContents(contents)).toContainEqual(expect.stringContaining('Stale, ambiguous or reused support anchor'));
  });
  it.each(['A', '<span class="rounded">A</span>', '{value}', '<span>{value}</span>'])('accepts a neutral static or text subtree %s', (contents) => {
    expect(checkContents(contents)).toEqual([]);
  });
});

describe('attribute names are case-insensitive', () => {
  const refused = expect.stringContaining('Stale, ambiguous or reused support anchor');
  const entryFor = (input: string) => {
    const found = findings(input);
    return { found, entry: { ...found.find((item) => item.kind === 'weak')!, reason: 'Existing fixture', support } as Exception };
  };
  const backgrounds = ['CLASS="bg-black"', 'Class="bg-black"', 'Style="background:black"', 'STYLE="background-color: black"'];
  it.each(backgrounds)('refuses %s on an intermediate element', (attr) => {
    const input = `${anchor}\n<div ${attr}>\n${child}\n</div>\n</div>`;
    expect(check(input)).toContainEqual(refused);
  });
  it.each(backgrounds)('refuses %s on the finding element itself', (attr) => {
    const { found, entry } = entryFor(`${anchor}\n<span class="text-amber-700" ${attr}>A</span>\n</div>`);
    expect(validateFindings(found, [entry])).toContainEqual(refused);
  });
  it.each(backgrounds)('refuses %s within the finding element', (attr) => {
    const input = `${anchor}\n<div class="text-amber-700"><span ${attr}>A</span></div>\n</div>`;
    const { found, entry } = entryFor(input);
    expect(validateFindings(found, [entry])).toContainEqual(refused);
  });
  it.each(backgrounds)('refuses %s as a competing background on the anchor', (attr) => {
    const opening = `<div class="bg-amber-50" ${attr}>`;
    const input = `${opening}\n${child}\n</div>`;
    expect(check(input, [{ ...exception, support: { ...support, ancestorStartTag: opening } }])).toContainEqual(refused);
  });
  it('refuses an anchor carrying two class attributes as ambiguous', () => {
    const opening = '<div class="bg-amber-50" CLASS="rounded">';
    expect(check(`${opening}\n${child}\n</div>`, [{ ...exception, support: { ...support, ancestorStartTag: opening } }])).toContainEqual(refused);
  });
  it('keeps neutral and lowercase controls unchanged', () => {
    expect(check(`${anchor}\n<div CLASS="rounded">\n${child}\n</div>\n</div>`)).toEqual([]);
    expect(check(`${anchor}\n<div Style="color: black">\n${child}\n</div>\n</div>`)).toEqual([]);
    expect(check(`${anchor}\n<div class="bg-black">\n${child}\n</div>\n</div>`)).toContainEqual(refused);
  });
});

describe('a literal <style> element in the finding element', () => {
  const refused = expect.stringContaining('Stale, ambiguous or reused support anchor');
  const run = (contents: string) => {
    const found = findings(`${anchor}\n<div class="text-amber-700">${contents}</div>\n</div>`);
    return validateFindings(found, [{ ...found.find((item) => item.kind === 'weak')!, reason: 'Existing fixture', support } as Exception]);
  };
  it.each(['<style>.x{background:black}</style>A', '<section><style>.x{background:black}</style>A</section>'])('refuses %s', (contents) => {
    expect(run(contents)).toContainEqual(refused);
  });
  it('still accepts a neutral static child', () => {
    expect(run('<span class="rounded">A</span>')).toEqual([]);
  });
});

describe('a literal <style> element elsewhere in the fragment', () => {
  const refused = expect.stringContaining('Stale, ambiguous or reused support anchor');
  it.each([
    `${anchor}\n${child}\n</div>\n<section><style>.x{background:black}</style></section>`,
    `<section><style>.x{background:black}</style></section>\n${anchor}\n${child}\n</div>`,
    `${anchor}\n<style>.x{background:black}</style>\n${child}\n</div>`,
    `${anchor}\n${child}\n</div>\n{#if flag}<style>.x{background:black}</style>{/if}`,
  ])('refuses support for %s', (input) => {
    expect(check(input)).toContainEqual(refused);
  });
  it('accepts a non-lowercase anchor class spelling', () => {
    const opening = '<div CLASS="bg-amber-50">';
    expect(check(`${opening}\n${child}\n</div>`, [{ ...exception, support: { ...support, ancestorStartTag: opening } }])).toEqual([]);
  });
});
