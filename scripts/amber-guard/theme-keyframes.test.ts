import { describe, expect, it } from 'vitest';
import { parseAmberPalette } from './palette';

const colors = ['#ffd166', '#ffb703', '#fb8500', '#e07600', '#c46700'];
const stops = [300, 400, 500, 600, 700].map((stop, i) => `--color-amber-${stop}: ${colors[i]};`);
const frames = '@keyframes pulse { from { opacity: 0; } 50% { opacity: .5; } to { opacity: 1; } }';

describe('plain theme with nested keyframes', () => {
  it.each([
    `@theme { ${frames} ${stops.join(' ')} }`,
    `@theme { ${stops.slice(0, 2).join(' ')} ${frames} ${stops.slice(2).join(' ')} }`,
    `@theme { ${stops.join(' ')} ${frames} }`,
    `@theme { ${stops.join(' ')} ${frames} @keyframes bounce { 0%, 100% { transform: translateY(0); } } }`,
    `@theme { ${stops.join(' ')} @keyframes 'pulse icon' { from { opacity: 0; } } }`,
  ])('returns the five theme overrides with keyframes: %s', (css) => {
    expect(parseAmberPalette(css)).toEqual(colors);
  });
  it('ignores amber declarations inside keyframe blocks', () => {
    const decoy = '@keyframes x { from { --color-amber-300: #112233; } }';
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} ${decoy} }`)).toEqual(colors);
    expect(() => parseAmberPalette(`@theme { ${stops.slice(1).join(' ')} ${decoy} }`)).toThrow();
  });
  it('keeps retuned overrides and ignores nested comment/string decoys', () => {
    const css = `@theme { ${stops.join(' ').replace('#ffd166', '#112233')} @keyframes x { from { content: "--color-amber-400: #000000; }"; /* } */ opacity: 0; } } }`;
    expect(parseAmberPalette(css)).toEqual(['#112233', ...colors.slice(1)]);
  });
  it.each([
    `@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } }`,
    `@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; }`,
    `@theme { ${stops.join(' ')} @media screen { .x { opacity: 0; } } }`,
    `@theme { ${stops.join(' ')} @keyframes { from { opacity: 0; } } }`,
    `@theme { ${stops.join(' ')} @keyframes bad name { from { opacity: 0; } } }`,
    `@theme { ${stops.join(' ')} @keyframes 123 { from { opacity: 0; } } }`,
    `@theme { ${stops.join(' ')} @keyframes x { @media screen { from { opacity: 0; } } } }`,
    `@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } } } }`,
    `@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } } } @theme inline { @keyframes x { from { opacity: 0; } } }`,
    `@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } } --color-amber-300: #123456; }`,
    `@theme { ${stops.join(' ').replace('#ffd166', 'oops')} ${frames} }`,
  ])('still fails closed for malformed, ambiguous or unsupported input: %s', (css) => {
    expect(() => parseAmberPalette(css)).toThrow();
  });
});
