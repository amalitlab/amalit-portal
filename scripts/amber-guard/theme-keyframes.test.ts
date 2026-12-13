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
  it.each([String.raw`foo\{bar`, String.raw`foo\}bar`, String.raw`foo\;bar`, String.raw`p\75 lse`])('accepts a valid escaped keyframe name %s', (name) => {
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} @keyframes ${name} { from { opacity: 0; } } }`)).toEqual(colors);
  });
  it('accepts comments around the keyframes prelude', () => {
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} /* before */ @keyframes /* name */ pulse { from { opacity: 0; } } }`)).toEqual(colors);
  });
  it('rejects invalid keyframe bodies and a missing declaration delimiter for the intended reason', () => {
    for (const body of ['opacity: 0;', 'from { .y { color: red; } }']) {
      expect(() => parseAmberPalette(`@theme { ${stops.join(' ')} @keyframes x { ${body} } }`)).toThrow('Malformed or unsupported @keyframes');
    }
    expect(() => parseAmberPalette(`@theme { ${stops.join(' ').slice(0, -1)} @keyframes x { from { opacity: 0; } } }`)).toThrow('Malformed or unsupported @theme');
  });
  it('ignores amber declarations inside keyframe blocks', () => {
    const decoy = '@keyframes x { from { --color-amber-300: #112233; } }';
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} ${decoy} }`)).toEqual(colors);
    expect(() => parseAmberPalette(`@theme { ${stops.slice(1).join(' ')} ${decoy} }`)).toThrow('Missing or duplicated amber-300 override (found 0)');
  });
  it('keeps retuned overrides and ignores nested comment/string decoys', () => {
    const css = `@theme { ${stops.join(' ').replace('#ffd166', '#112233')} @keyframes x { from { content: "--color-amber-400: #000000; }"; /* } */ opacity: 0; } } }`;
    expect(parseAmberPalette(css)).toEqual(['#112233', ...colors.slice(1)]);
  });
  it.each([
    [`@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } }`, /Unclosed block/],
    [`@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; }`, /Unclosed block/],
    [`@theme { ${stops.join(' ')} @media screen { .x { opacity: 0; } } }`, /Malformed or unsupported @theme/],
    [`@theme { ${stops.join(' ')} @keyframes { from { opacity: 0; } } }`, /Malformed or unsupported @keyframes/],
    [`@theme { ${stops.join(' ')} @keyframes bad name { from { opacity: 0; } } }`, /Malformed or unsupported @keyframes/],
    [`@theme { ${stops.join(' ')} @keyframes 123 { from { opacity: 0; } } }`, /Malformed or unsupported @keyframes/],
    [`@theme { ${stops.join(' ')} @keyframes x { @media screen { from { opacity: 0; } } } }`, /Malformed or unsupported @keyframes/],
    [`@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } } } }`, /Unexpected }/],
    [`@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } } } @theme inline { @keyframes x { from { opacity: 0; } } }`, /Malformed or unsupported @theme/],
    [`@theme { ${stops.join(' ')} @keyframes x { from { opacity: 0; } } --color-amber-300: #123456; }`, /Missing or duplicated amber-300 override \(found 2\)/],
    [`@theme { ${stops.join(' ').replace('#ffd166', 'oops')} ${frames} }`, /Malformed amber-300 override/],
  ])('fails closed for the intended reason: %s', (css, reason) => {
    expect(() => parseAmberPalette(css)).toThrow(reason);
  });
});

describe('malformed keyframe names', () => {
  it('refuses a long invalid escaped name without stalling the guard', async () => {
    const { spawnSync } = await import('node:child_process');
    const { pathToFileURL } = await import('node:url');
    const { resolve } = await import('node:path');
    const moduleUrl = pathToFileURL(resolve('scripts/amber-guard/palette.ts')).href;
    const css = `@theme { ${stops.join(' ')} @keyframes x${'\\aaaaaa'.repeat(14)}! { from { opacity: 0; } } }`;
    const script = `import { parseAmberPalette } from ${JSON.stringify(moduleUrl)}; try { parseAmberPalette(process.argv[1]); process.exitCode = 1; } catch { process.exitCode = 0; }`;
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script, css], { timeout: 5000, encoding: 'utf8' });
    expect(result.error?.message).toBeUndefined();
    expect(result.status).toBe(0);
  }, 10000);
  it.each(['default', 'none'])('refuses reserved keyframe name %s', (name) => {
    expect(() => parseAmberPalette(`@theme { ${stops.join(' ')} @keyframes ${name} { from { opacity: 0; } } }`)).toThrow('Malformed or unsupported @keyframes');
  });
});
