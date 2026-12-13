import { describe, expect, it } from 'vitest';
import { inspectSource } from './amber-guard';
import { fixtureColors } from './test-palette';

const scan = (file: string, source: string) => inspectSource(file, source, fixtureColors);
const weak = (file: string, source: string) => scan(file, source).filter((finding) => finding.kind === 'weak');

describe('SVG text fills', () => {
  it.each(['svelte', 'svg', 'html'])('counts text and tspan but not icon shapes in %s', (ext) => {
    const source = '<svg><text fill="#c46700">A</text><tspan fill="#c46700">B</tspan><path fill="#c46700"/><circle fill="#c46700"/></svg>';
    expect(weak(`src/example.${ext}`, source)).toHaveLength(2);
  });
});

describe('structural dark-only CSS', () => {
  it.each(['css', 'svelte'])('excludes only proven dark roots in %s', (ext) => {
    const wrap = (css: string) => ext === 'svelte' ? `<style>${css}</style>` : css;
    const file = `src/example.${ext}`;
    expect(weak(file, wrap('.dark .x { color: #c46700; }'))).toHaveLength(0);
    expect(weak(file, wrap('.dark .x, .dark .y { color: #c46700; }'))).toHaveLength(0);
    for (const selector of ['.dark .x, .light .x', '.notdark .x', '.dark-theme .x', '.x']) {
      expect(weak(file, wrap(`${selector} { color: #c46700; }`))).toHaveLength(1);
    }
    expect(weak(file, wrap('@media (prefers-color-scheme: dark) { .x { color: #c46700; } }'))).toHaveLength(1);
    expect(weak(file, wrap('@media (prefers-color-scheme: light) { .dark .x { color: #c46700; } }'))).toHaveLength(0);
    expect(weak(file, wrap('.x { border-color: #c46700; background-color: #c46700; }'))).toHaveLength(0);
  });
  it('fails closed on malformed CSS', () => {
    expect(() => scan('src/example.css', '.dark .x { color: #c46700')).toThrow();
  });
});

describe('conservative boundaries', () => {
  it('keeps global, nested, pseudo and sibling selectors as candidates when rooting is not proven', () => {
    for (const selector of [':global(.dark) .x', '.dark + .x', '.dark ~ .x', ':is(.dark, .light) .x', '.dark-theme .x']) {
      expect(weak('src/example.css', `${selector} { color: #c46700 }`)).toHaveLength(1);
    }
    expect(weak('src/example.css', '.dark .x { & .y { color: #c46700 } }')).toHaveLength(1);
  });
  it('limits HTML text fills to SVG namespace', () => {
    expect(weak('src/example.html', '<text fill="#c46700">x</text>')).toHaveLength(0);
  });
  it('preserves ordinary inline colour findings', () => {
    expect(weak('src/example.svelte', '<p style="color: #c46700">x</p>')).toHaveLength(1);
  });
});

describe('embedded CSS', () => {
  it.each(['html', 'svg'])('uses structural CSS classification in %s style elements', (ext) => {
    const wrapper = ext === 'svg' ? (css: string) => `<svg><style>${css}</style></svg>` : (css: string) => `<style>${css}</style>`;
    expect(weak(`src/example.${ext}`, wrapper('.dark .x { color: #c46700 }'))).toHaveLength(0);
    expect(weak(`src/example.${ext}`, wrapper('@media (prefers-color-scheme: dark) { .x { color: #c46700 } }'))).toHaveLength(1);
  });
});

describe('uncomputed fills', () => {
  it.each(['svelte', 'svg', 'html'])('does not classify CSS variables as literal fills in %s', (ext) => {
    expect(weak(`src/example.${ext}`, '<svg><text fill="VAR(--color-amber-600)">x</text></svg>')).toHaveLength(0);
  });
});

describe('Svelte fill regression controls', () => {
  it.each([
    `<svg><text fill={'#c46700'}>x</text></svg>`,
    `<svg><text fill={on ? '#c46700' : 'currentColor'}>x</text></svg>`,
    `<svg><text fill="{'#c46700'}">x</text></svg>`,
    `<text fill="#c46700">x</text>`,
    `<tspan fill="#c46700">x</tspan>`,
    `<g><text fill="#c46700">x</text></g>`,
    `{#snippet icon()}<text fill="#c46700">x</text>{/snippet}`,
    `<svelte:options namespace="svg"/><text fill="#c46700">x</text>`,
    "<svg><text fill={`#c46700`}>x</text></svg>",
  ])('retains the weak literal in %s', (source) => {
    expect(weak('src/example.svelte', source)).toHaveLength(1);
  });
  it('does not treat a component prop nested in text as an SVG fill', () => {
    expect(weak('src/example.svelte', '<svg><text><Foo fill="#c46700"/></text></svg>')).toHaveLength(0);
  });
  it('also excludes a top-level component fill prop', () => {
    expect(weak('src/example.svelte', '<Foo fill="#c46700"/>')).toHaveLength(0);
  });
  it('conservatively flags Svelte text even inside foreignObject', () => {
    expect(weak('src/example.svelte', '<svg><foreignObject><text fill="#c46700">x</text></foreignObject></svg>')).toHaveLength(1);
  });
  it('retains a candidate when a listed hex in the expression is not the resulting fill', () => {
    expect(weak('src/example.svelte', `<svg><text fill={flag ? lookup('#c46700') : 'currentColor'}>x</text></svg>`)).toHaveLength(1);
  });
  it('conservatively retains a palette hex in a fill expression comment', () => {
    expect(weak('src/example.svelte', "<svg><text fill={'currentColor'}>x</text></svg>")).toEqual([]);
    const source = "<svg><text fill={/* #c46700 */ 'currentColor'}>x</text></svg>";
    expect(weak('src/example.svelte', source)).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: "fill @ fill={/* #c46700 */ 'currentColor'}" },
    ]);
  });
});

describe('CSS offsets and selector alternatives', () => {
  it.each(['svelte', 'html', 'svg'])('maps CSS positions after Unicode and outside styles in %s', (ext) => {
    const styles = '<style>.dark > .x { color: #c46700 !important; color: #c46700; } .light .x { color: #c46700; }</style>';
    const prefix = ext === 'svg' ? '<svg><text style="color: #c46700">é😀</text>' : '<p style="color: #c46700">é😀</p>';
    const suffix = ext === 'svg' ? '</svg>' : '';
    expect(weak(`src/example.${ext}`, prefix + styles + suffix)).toHaveLength(2);
  });
  it('does not exempt a mixed selector with a misleading dark name', () => {
    expect(weak('src/example.css', '.dark > .x, .dark-theme .x { color: #c46700 }')).toHaveLength(1);
  });
});

describe('fail-closed selector proof', () => {
  it('keeps a bare dark selector as a candidate', () => {
    // A bare class can style the theme root itself; only rooted descendants are exempt.
    const source = '.dark { color: #c46700; }';
    expect(weak('src/example.css', source)).toEqual([
      { file: 'src/example.css', kind: 'weak', signature: `color: #c46700 @ ${source}` },
    ]);
  });
  it('ignores CSS selector comments without exempting light alternatives', () => {
    const dark = '.dark/**/ > .x { color: #c46700; }';
    const mixed = '.dark/**/ > .x, .light .x { color: #c46700; }';
    expect(weak('src/example.css', dark)).toEqual([]);
    expect(weak('src/example.css', mixed)).toEqual([
      { file: 'src/example.css', kind: 'weak', signature: `color: #c46700 @ ${mixed}` },
    ]);
    for (const light of ['/* .dark > */ .x { color: #c46700; }', '.light /* , .dark */ .x { color: #c46700; }']) {
      expect(weak('src/example.css', light)).toEqual([
        { file: 'src/example.css', kind: 'weak', signature: `color: #c46700 @ ${light}` },
      ]);
    }
  });
  it('refuses a Svelte style selector with a comment before its combinator', () => {
    // The code identifies Svelte's own selector refusal without pinning its message wording.
    expect(() => scan('src/example.svelte', '<style>.dark/**/ > .x { color: #c46700; }</style>')).toThrow(expect.objectContaining({ code: 'css_expected_identifier' }));
  });
  it('scans the same Svelte selector without the comment and does not throw', () => {
    // Pairs with the refusal above: the comment is what the parser refuses, not any scanner failure.
    expect(() => scan('src/example.svelte', '<style>.dark > .x { color: #c46700; }</style>')).not.toThrow();
  });
  it('preserves light candidates before and after a dark style after Unicode and newlines', () => {
    const before = `<p style="color: #c46700">${'é😀'.repeat(32)}</p>`;
    const dark = '.dark > .x { color: #c46700; }';
    const light = '.light { color: #c46700; }';
    const styles = ['<style>', dark, light, '</style>'].join('\n');
    const after = '<p style="color: #c46700">after</p>';
    expect(weak('src/example.svelte', [before, styles, after].join('\n'))).toEqual([
      { file: 'src/example.svelte', kind: 'weak', signature: `color: #c46700 @ ${before}` },
      { file: 'src/example.svelte', kind: 'weak', signature: `color: #c46700 @ ${light}` },
      { file: 'src/example.svelte', kind: 'weak', signature: `color: #c46700 @ ${after}` },
    ]);
  });
  it('does not exempt a nested selector even when its own text starts at .dark', () => {
    expect(weak('src/example.css', '.container { .dark .x { color: #c46700 } }')).toHaveLength(1);
  });
  it('keeps a candidate when PostCSS accepts CSS but selector parsing fails', () => {
    expect(weak('src/example.css', '.dark .x, .foo[=x] { color: #c46700 }')).toHaveLength(1);
  });
});
