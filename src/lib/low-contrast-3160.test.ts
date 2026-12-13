// #3160: the low-contrast pairs the #3149 audit found outside the amber ones. Each pin reads the class string at its
// site and measures it against the backdrop it is drawn on: 4.5:1 for text, 3:1 for a non-text icon.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { taskStateChipClass } from '$lib/agent-tasks/status';
import { statusChipClass } from '$lib/flow/runs';

const appCss = readFileSync('src/app.css', 'utf8');
const tailwind = readFileSync('node_modules/tailwindcss/theme.css', 'utf8');
const declared = (sheet: string, name: string) => sheet.match(new RegExp(`--color-${name}:\\s*([^;]+);`))?.[1].trim();

function linearFromOklch(l: number, c: number, hDeg: number): number[] {
  const h = (hDeg * Math.PI) / 180;
  const a = c * Math.cos(h);
  const b = c * Math.sin(h);
  const x = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const y = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const z = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
    -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
    -0.0041960863 * x - 0.7034186147 * y + 1.707614701 * z,
  ].map((v) => Math.min(1, Math.max(0, v)));
}

// An app.css override wins over Tailwind's default, as in the built stylesheet. Anything unreadable throws.
function luminance(name: string): number {
  let lin: number[];
  const value = name === 'white' ? '#ffffff' : (declared(appCss, name) ?? declared(tailwind, name));
  if (value && /^#[0-9a-fA-F]{6}$/.test(value)) {
    lin = [1, 3, 5]
      .map((i) => parseInt(value.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  } else {
    const m = value?.match(/^oklch\(\s*([\d.]+)%\s+([\d.]+)\s+([\d.]+)\s*\)$/);
    if (!m) throw new Error(`no readable colour token for ${name}: ${value}`);
    lin = linearFromOklch(Number(m[1]) / 100, Number(m[2]), Number(m[3]));
  }
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function ratio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The colour a class string gives `utility` under exactly this variant prefix. Throws unless it names one. */
function colour(classes: string, utility: 'text' | 'bg', prefix = ''): string {
  const found = classes
    .split(/\s+/)
    .map((c) => c.match(new RegExp(`^${prefix}${utility}-(white|[a-z]+-\\d{2,3})$`))?.[1])
    .filter((c): c is string => !!c);
  if (found.length !== 1) throw new Error(`expected one ${prefix}${utility} colour in "${classes}", got ${found.join(',')}`);
  return found[0];
}

const source = (file: string) => readFileSync(file, 'utf8');
/** The one capture of `pattern` in `file`: a moved or reworded site fails here rather than passing unmeasured. */
function site(file: string, pattern: RegExp): string {
  const found = [...source(file).matchAll(new RegExp(pattern, 'g'))].map((m) => m[1]);
  if (found.length !== 1) throw new Error(`${file}: ${pattern} matched ${found.length} times`);
  return found[0];
}

const lib = 'src/lib/components';

describe('text on filled chips and buttons (#3160 rows 1, 2, 3, 5, 12)', () => {
  it('row 1: every chat sender initial reads in both themes, and the four senders stay distinct', () => {
    const rows = [...source(`${lib}/ChatThread.svelte`).matchAll(/\{ avatar: '([^']+)', avatar_text: '([^']+)' \}/g)];
    expect(rows).toHaveLength(4);
    for (const [, avatar, text] of rows) {
      expect(ratio(colour(text, 'text'), colour(avatar, 'bg'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(colour(text, 'text', 'dark:'), colour(avatar, 'bg', 'dark:'))).toBeGreaterThanOrEqual(4.5);
    }
    expect(new Set(rows.map((r) => colour(r[1], 'bg'))).size).toBe(4);
    expect(new Set(rows.map((r) => colour(r[1], 'bg', 'dark:'))).size).toBe(4);
  });

  it('row 2: each verdict badge', () => {
    const file = `${lib}/agent-tester/VerdictBadge.svelte`;
    const badge = source(file).match(/const badgeClass = \$derived\(([\s\S]*?)\);/)![1];
    const values = [...badge.matchAll(/'(bg-[^']+)'/g)].map((m) => m[1]);
    expect(values).toHaveLength(3);
    for (const v of values) expect(ratio(colour(v, 'text'), colour(v, 'bg'))).toBeGreaterThanOrEqual(4.5);
  });

  it('row 3: the pressed run filter', () => {
    const on = site(`${lib}/AppRunsTable.svelte`, /const pressedClass = \(on: boolean\) => on \? '([^']+)'/);
    expect(ratio(colour(on, 'text'), colour(on, 'bg'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colour(on, 'text'), colour(on, 'bg', 'dark:'))).toBeGreaterThanOrEqual(4.5);
  });

  it('row 5: the no-verdict fixture chip', () => {
    const chip = site(`${lib}/agent-tester/FixtureList.svelte`, /return '(bg-zinc-100 [^']+)';/);
    expect(ratio(colour(chip, 'text'), colour(chip, 'bg'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colour(chip, 'text', 'dark:'), colour(chip, 'bg', 'dark:'))).toBeGreaterThanOrEqual(4.5);
  });

  // Measured 4.496:1 on all three real routes, a rounding step under the bar.
  it('row 10: the PUBLIC, Agent and completed-run chips', () => {
    const chips = [
      site('src/routes/app/orgs/[id]/memories/+page.svelte', /row\.badge === 'PUBLIC'\s*\n\s*\? '([^']+)'/),
      site('src/routes/app/search/+page.svelte', /agent: \{ label: 'Agent', cls: '([^']+)'/),
      statusChipClass('COMPLETED'),
    ];
    for (const chip of chips) expect(ratio(colour(chip, 'text'), colour(chip, 'bg'))).toBeGreaterThanOrEqual(4.6);
  });

  it('row 12: the cancelled task chip', () => {
    const chip = taskStateChipClass('cancelled');
    expect(ratio(colour(chip, 'text'), colour(chip, 'bg'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colour(chip, 'text', 'dark:'), colour(chip, 'bg', 'dark:'))).toBeGreaterThanOrEqual(4.5);
  });
});

describe('menu, JSON view and status icons (#3160 rows 4, 6, 7, 8)', () => {
  it('row 4: a danger menu item, at rest and hovered', () => {
    const danger = site(`${lib}/NodeActionsMenu.svelte`, /action\.danger\s*\n\s*\? '([^']+)'/);
    expect(ratio(colour(danger, 'text'), 'white')).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colour(danger, 'text', 'hover:'), 'zinc-100')).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colour(danger, 'text', 'dark:'), 'zinc-900')).toBeGreaterThanOrEqual(4.5);
    expect(ratio(colour(danger, 'text', 'dark:hover:'), 'zinc-800')).toBeGreaterThanOrEqual(4.5);
  });

  const nodePage = 'src/routes/app/memories/[id]/nodes/[nodeId]/+page.svelte';
  for (const [row, token] of [
    [6, 'string'],
    [7, 'punct'],
  ] as const) {
    it(`row ${row}: JSON ${token} tokens on the view's fill`, () => {
      const classes = site(nodePage, new RegExp(`\\n    ${token}: '(text-[^']+)',`));
      expect(ratio(colour(classes, 'text'), 'zinc-50')).toBeGreaterThanOrEqual(4.5);
      expect(ratio(colour(classes, 'text', 'dark:'), 'zinc-950')).toBeGreaterThanOrEqual(4.5);
    });
  }

  it('row 8: the "not set" status icon (non-text)', () => {
    const icon = site(`${lib}/NodeStatusIcons.svelte`, /: '(text-zinc-\d+ hover:bg-zinc-100 [^']+)';/);
    expect(ratio(colour(icon, 'text'), 'zinc-50')).toBeGreaterThanOrEqual(3);
    expect(ratio(colour(icon, 'text'), 'zinc-100')).toBeGreaterThanOrEqual(3);
    expect(ratio(colour(icon, 'text', 'dark:'), 'zinc-900')).toBeGreaterThanOrEqual(3);
    expect(ratio(colour(icon, 'text', 'dark:'), colour(icon, 'bg', 'dark:hover:'))).toBeGreaterThanOrEqual(3);
  });
});

// Row 9. The light colour is one unlayered rule in app.css, which beats every placeholder utility on an input or
// textarea; dark has no rule, so each site's own class decides it.
describe('placeholders (#3160 row 9)', () => {
  const files = (readdirSync('src', { recursive: true }) as string[])
    .filter((f) => /\.(svelte|ts)$/.test(f) && !/\.test\.ts$/.test(f))
    .map((f) => `src/${f}`);
  // CommandBar picks its theme in script, so it has no `dark:` variants; it is pinned below.
  const used = files
    .filter((f) => !f.endsWith('/CommandBar.svelte'))
    .flatMap((f) => [...source(f).matchAll(/(?<![\w-])((?:dark:)?placeholder(?:-|:text-)zinc-\d+)/g)].map((m) => `${f} ${m[1]}`));

  it('every placeholder utility is zinc-500 in light and zinc-400 in dark', () => {
    expect(used.length).toBeGreaterThan(100);
    expect(
      used.filter((u) => !/ (placeholder(-|:text-)zinc-500|dark:placeholder(-|:text-)zinc-400)$/.test(u)),
    ).toEqual([]);
  });

  it('a site that names a light placeholder colour names the dark one too', () => {
    const lines = files.flatMap((f) => source(f).split('\n').map((line) => ({ f, line })));
    expect(
      lines
        .filter(({ f, line }) => !f.endsWith('/CommandBar.svelte') && /(?<![:\w-])placeholder(-|:text-)zinc-/.test(line))
        .filter(({ line }) => !/dark:placeholder/.test(line))
        .map(({ f }) => f),
    ).toEqual([]);
  });

  it('the global light rule is zinc-500, which clears 4.5:1 on the white it forces', () => {
    expect(appCss).toMatch(/input::placeholder,\s*\n\s*html:not\(\.dark\) textarea::placeholder \{\s*\n\s*color: rgb\(113 113 122\); \/\* zinc-500 \*\//);
    expect(ratio('zinc-500', 'white')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('zinc-400', 'zinc-800')).toBeGreaterThanOrEqual(4.5);
    expect(ratio('zinc-400', 'zinc-900')).toBeGreaterThanOrEqual(4.5);
  });
});

describe('command bar (#3160 rows 11, 13, 14)', () => {
  const file = `${lib}/CommandBar.svelte`;
  const text = source(file);
  // [dark, light] of every `dark ? '…' : '…'` pair that follows `after` in the markup.
  const pair = (after: RegExp): [string, string] => {
    const m = text.match(new RegExp(`${after.source}[\\s\\S]*?dark \\? '([^']+)' : '([^']+)'`));
    if (!m) throw new Error(`no theme pair after ${after}`);
    return [m[1], m[2]];
  };
  // The lightest and darkest fills the bar and its list take: idle, activated, the five tints and the selected row.
  const lightFills = ['white', 'zinc-100', 'blue-50', 'violet-50', 'emerald-50', 'amber-50', 'rose-50'];
  const darkFills = ['zinc-800', 'zinc-900', 'blue-950', 'violet-950', 'emerald-950', 'amber-950', 'rose-950'];
  const onEveryFill = ([dark, light]: [string, string], min: number) => {
    for (const fill of lightFills) expect(ratio(colour(light, 'text'), fill), `light on ${fill}`).toBeGreaterThanOrEqual(min);
    for (const fill of darkFills) expect(ratio(colour(dark, 'text'), fill), `dark on ${fill}`).toBeGreaterThanOrEqual(min);
  };

  it('row 13: the argument hint', () => onEveryFill(pair(/<span class="invisible">\{value\}<\/span>/), 4.5));

  it('row 11: the row description, and the "current" and "no organizations" notes beside it', () => {
    const notes = [...text.matchAll(/text-xs \{dark \? '([^']+)' : '([^']+)'\}/g)];
    expect(notes).toHaveLength(3);
    for (const [, dark, light] of notes) onEveryFill([dark, light], 4.5);
  });

  it('row 13: the placeholder (dark from its class, light from the global rule)', () => {
    const [dark] = pair(/class="relative w-full bg-transparent/);
    for (const fill of darkFills) expect(ratio(dark.match(/placeholder-(zinc-\d+)/)![1], fill)).toBeGreaterThanOrEqual(4.5);
  });

  it('row 14: the clear and run icons (non-text)', () => {
    onEveryFill(pair(/onclick=\{clear\}[\s\S]*?class="flex shrink-0/), 3);
    onEveryFill(pair(/type="submit"[\s\S]*?disabled:opacity-40/), 3);
  });
});

it('row 15: the assertion mode label and rationale summary on each verdict fill', () => {
  const file = `${lib}/agent-tester/VerdictBadge.svelte`;
  for (const pattern of [/<span class="(text-xs text-zinc-[^"]+)">/, /<summary class="cursor-pointer ([^"]+)">/]) {
    const classes = site(file, pattern);
    for (const fill of ['zinc-50', 'emerald-50', 'red-50']) expect(ratio(colour(classes, 'text'), fill)).toBeGreaterThanOrEqual(4.5);
    for (const fill of ['zinc-900', 'emerald-950', 'red-950'])
      expect(ratio(colour(classes, 'text', 'dark:'), fill)).toBeGreaterThanOrEqual(4.5);
  }
});

// The sites added to the issue after its first freeze: the same two pairs at eleven more places.
describe('more sites of rows 3 and 10 (#3160)', () => {
  it('row 10: every other green-100 chip, and no light green-700 on green-100 is left', () => {
    const files = [
      `${lib}/flow/FlowNodeCard.svelte`,
      `${lib}/flow/ConversationGroupCard.svelte`,
      `${lib}/AiServiceConfigManager.svelte`,
      'src/routes/app/orgs/[id]/memories/+page.svelte',
      'src/routes/app/orgs/[id]/agents/+page.svelte',
      'src/routes/app/agents/[id]/conversations/+page.svelte',
      'src/routes/app/orgs/[id]/integrations/+page.svelte',
    ];
    for (const file of files) {
      const chips = source(file)
        .split('\n')
        .filter((l) => /(?<![\w:-])bg-green-100(?![\w/])/.test(l));
      expect(chips.length, file).toBeGreaterThan(0);
      for (const line of chips) {
        expect(line, file).toMatch(/(?<![\w:-])text-green-800/);
        expect(line, file).not.toMatch(/(?<![\w:-])text-green-700/);
      }
    }
    expect(ratio('green-800', 'green-100')).toBeGreaterThanOrEqual(4.6);
  });

  for (const file of [
    `${lib}/ChatThread.svelte`,
    `${lib}/TeamChatThread.svelte`,
    `${lib}/agent-tasks/TaskFindings.svelte`,
    `${lib}/WorklogTable.svelte`,
  ]) {
    it(`row 3: white on the primary button of ${file.split('/').pop()}, at rest and hovered, in both themes`, () => {
      const button = site(file, /class="([^"]*dark:bg-indigo-\d00[^"]*text-white[^"]*|[^"]*text-white[^"]*dark:bg-indigo-\d00[^"]*)"/);
      for (const prefix of ['', 'hover:', 'dark:', 'dark:hover:']) {
        expect(ratio('white', colour(button, 'bg', prefix)), `${prefix}bg`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }
});
