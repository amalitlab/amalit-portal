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
  it.each([String.raw`foo\{bar`, String.raw`foo\}bar`, String.raw`foo\;bar`, String.raw`p\75 lse`, 'x\\a\u00a0y'])('accepts a valid escaped keyframe name %s', (name) => {
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} @keyframes ${name} { from { opacity: 0; } } }`)).toEqual(colors);
  });
  it.each([String.raw`foo\{bar`, String.raw`foo\}bar`])('accepts escaped braces in a keyframe declaration value: %s', (value) => {
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} @keyframes x { from { --marker: ${value}; } } }`)).toEqual(colors);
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
  it.each(['\\aaaaaa'.repeat(14), ('\\a' + '\u00a0').repeat(30)])('refuses a long invalid escaped name without stalling the guard', async (escaped) => {
    const { spawnSync } = await import('node:child_process');
    const { pathToFileURL } = await import('node:url');
    const { resolve } = await import('node:path');
    const moduleUrl = pathToFileURL(resolve('scripts/amber-guard/palette.ts')).href;
    const css = `@theme { ${stops.join(' ')} @keyframes x${escaped}! { from { opacity: 0; } } }`;
    const script = `import { parseAmberPalette } from ${JSON.stringify(moduleUrl)}; try { parseAmberPalette(process.argv[1]); process.exitCode = 1; } catch (error) { process.exitCode = error.message.includes('Malformed or unsupported @keyframes') ? 0 : 2; }`;
    const result = spawnSync(process.execPath, ['--experimental-strip-types', '--input-type=module', '-e', script, css], { timeout: 5000, encoding: 'utf8' });
    expect(result.error?.message).toBeUndefined();
    expect(result.status).toBe(0);
  }, 10000);
  it.each(['default', 'none'])('refuses reserved keyframe name %s', (name) => {
    expect(() => parseAmberPalette(`@theme { ${stops.join(' ')} @keyframes ${name} { from { opacity: 0; } } }`)).toThrow('Malformed or unsupported @keyframes');
  });
});

describe('escaped declaration delimiters', () => {
  it.each(['(a; --color-amber-300: #ffd166; b)', '[a; --color-amber-300: #ffd166; b]', '(a; [b; c]; d)'])('does not count declarations inside a grouped value: %s', (value) => {
    expect(() => parseAmberPalette(`@theme { --x: ${value}; ${stops.slice(1).join(' ')} }`)).toThrow('Missing or duplicated amber-300 override (found 0)');
    expect(parseAmberPalette(`@theme { --x: ${value}; ${stops.join(' ')} }`)).toEqual(colors);
  });
  it('accepts a CSS hex escape followed by CRLF in a keyframe name', () => {
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} @keyframes x\\a\r\ny { from { opacity: 0; } } }`)).toEqual(colors);
  });
  it('distinguishes fake and real overrides after grouped values in modified themes', () => {
    expect(parseAmberPalette(`@theme { ${stops.join(' ')} } @theme inline { --x: (a; --color-amber-300: #111111; b); }`)).toEqual(colors);
    expect(() => parseAmberPalette(`@theme { ${stops.join(' ')} } @theme inline { --x: (a; b); --color-amber-300: #111111; }`)).toThrow('Amber override in modified @theme block is unsupported');
  });
  it.each(['(a]', '[a)', '(a'])('rejects malformed groups: %s', (value) => {
    expect(() => parseAmberPalette(`@theme { --x: ${value}; ${stops.join(' ')} }`)).toThrow();
  });
  it('refuses a stray closing parenthesis after the five stops with the splitter error', () => {
    // PostCSS accepts this one, so only the declaration splitter can refuse it.
    expect(() => parseAmberPalette(`@theme { ${stops.join(' ')} --x: a); }`)).toThrow('Malformed @theme declaration');
  });
  it('does not count an amber-like substring inside another declaration value', () => {
    const css = `@theme { --x: a\\; --color-amber-300: #ffd166; ${stops.slice(1).join(' ')} }`;
    expect(() => parseAmberPalette(css)).toThrow('Missing or duplicated amber-300 override (found 0)');
  });
  it('accepts a real override after an escaped semicolon in an unrelated value', () => {
    const css = `@theme { --x: a\\; b; ${stops.join(' ')} }`;
    expect(parseAmberPalette(css)).toEqual(colors);
  });
  it('treats a semicolon after an escaped backslash as a delimiter', () => {
    const css = `@theme { --x: a\\\\; ${stops.join(' ')} }`;
    expect(parseAmberPalette(css)).toEqual(colors);
  });
  it('does not treat an escaped semicolon as an override in a modified theme', () => {
    const css = `@theme { ${stops.join(' ')} } @theme inline { --x: a\\; --color-amber-300: #111111; }`;
    expect(parseAmberPalette(css)).toEqual(colors);
  });
  it('still rejects a real override after an escaped semicolon in a modified theme', () => {
    const css = `@theme { ${stops.join(' ')} } @theme inline { --x: a\\; b; --color-amber-300: #111111; }`;
    expect(() => parseAmberPalette(css)).toThrow('Amber override in modified @theme block is unsupported');
  });
});
