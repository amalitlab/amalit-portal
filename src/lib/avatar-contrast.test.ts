// #3155: the team-chat avatar draws a 12px white initial on a hashed fill, so
// every fill must clear WCAG AA (4.5:1) at rest and, for the linked avatar,
// under its hover effect.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { avatarColorOf } from '$lib/components/team-chat-thread';

type Rgb = [number, number, number]; // gamma-encoded sRGB, 0..1

const css = ['node_modules/tailwindcss/theme.css', 'src/app.css'].map((f) => readFileSync(f, 'utf8')).join('\n');

const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
const decode = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const clamp = (v: number) => Math.min(1, Math.max(0, v));

// Out-of-gamut channels are clipped to sRGB, which approximates what a browser
// paints. Measure in a browser before trusting a result close to 4.5:1.
function oklchToClippedRgb(l: number, c: number, hDeg: number): Rgb {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_
  ].map((v) => encode(clamp(v))) as Rgb;
}

/** The colour a ramp stop renders as; a src/app.css override wins (it comes last). */
function token(name: string): Rgb {
  const value = [...css.matchAll(new RegExp(`--color-${name}:\\s*([^;]+);`, 'g'))].at(-1)?.[1].trim();
  if (value && /^#[0-9a-f]{6}$/i.test(value)) {
    return [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16) / 255) as Rgb;
  }
  const m = value?.match(/^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/);
  if (!m) throw new Error(`--color-${name}: not a readable ramp stop (${value})`);
  return oklchToClippedRgb(Number(m[1]) / 100, Number(m[2]), Number(m[3]));
}

const luminance = (c: Rgb) => 0.2126 * decode(c[0]) + 0.7152 * decode(c[1]) + 0.0722 * decode(c[2]);
function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

const WHITE: Rgb = [1, 1, 1];

// Every fill the hash can pick, found through the function the component calls.
const fills = [...new Set(Array.from({ length: 200 }, (_, i) => avatarColorOf(`author ${i}`)))];

const thread = readFileSync('src/lib/components/TeamChatThread.svelte', 'utf8');
const avatarClasses = thread.match(/class="[^"]*\{avatarColorOf\(label\)\}"/g) ?? [];
// The two avatar forms apart: a hover effect belongs to the link alone.
const linkElement = thread.split(/<(?=a\b)/).find((s) => s.includes('data-testid="team-chat-avatar-link"'))?.split('</a>')[0];
const linkedClass = avatarClasses.find((c) => linkElement?.includes(c));
const unlinkedClasses = avatarClasses.filter((c) => c !== linkedClass);
const hoverIn = (c: string) => c.match(/(?<=hover:)[^\s"]+/g) ?? [];
const hoverUtilities = hoverIn(linkedClass ?? '');

/** What a hover utility does to a painted pixel, over the white light-theme page (the worst case). */
function underHover(colour: Rgb, utility: string): Rgb {
  const m = utility.match(/^(brightness|opacity)-(\d+)$/);
  if (!m) throw new Error(`hover:${utility}: this test cannot measure it; teach it or measure by hand`);
  const n = Number(m[2]) / 100;
  return colour.map((v) => (m[1] === 'brightness' ? clamp(v * n) : v * n + (1 - n))) as Rgb;
}

describe('team-chat avatar initials contrast', () => {
  it('covers six fills, both avatar forms and a white initial', () => {
    expect(fills).toHaveLength(6);
    expect(avatarClasses).toHaveLength(2);
    expect(thread.match(/text-xs font-semibold text-white">\{authorInitialOf\(label\)\}/g)).toHaveLength(2);
    expect(hoverUtilities).toHaveLength(1);
    expect(unlinkedClasses).toHaveLength(1);
    expect(hoverIn(unlinkedClasses[0])).toEqual([]);
  });

  it.each(fills)('%s clears 4.5:1 at rest', (fill) => {
    expect(contrast(WHITE, token(fill.replace(/^bg-/, '')))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(fills)('%s clears 4.5:1 while the linked avatar is hovered', (fill) => {
    const utility = hoverUtilities[0] ?? ''; // '' throws in underHover
    const ratio = contrast(underHover(WHITE, utility), underHover(token(fill.replace(/^bg-/, '')), utility));
    expect(ratio).toBeGreaterThanOrEqual(4.5);
  });
});
