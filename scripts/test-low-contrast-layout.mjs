// #3160: the placeholder and command bar colours as a browser paints them, with the compiled stylesheet. The node test
// (src/lib/low-contrast-3160.test.ts) reads class strings against assumed backdrops; it cannot see app.css forcing a
// white fill over `bg-zinc-900` in light, nor a translucent fill over the surface under it.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:low-contrast
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const sources = readdirSync('src', { recursive: true })
  .filter((f) => /\.(svelte|ts)$/.test(f) && !/\.test\.ts$/.test(f))
  .map((f) => [`src/${f}`, readFileSync(`src/${f}`, 'utf8')]);
const isCommandBar = (file) => file.endsWith('/CommandBar.svelte');

// Every class string that names a placeholder colour: a `class="…"` attribute, which may span lines, or a one-line
// string in script. `{…}` expressions are dropped. An occurrence inside neither fails the run.
const utility = /(?<![\w-])placeholder(?:-|:text-)(?!disabled)[a-z[]/g;
const strings = /class="((?:[^"{}]|\{[^{}]*\})*)"|"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`/g;
const fields = new Map();
for (const [file, text] of sources) {
  if (isCommandBar(file)) continue;
  const covered = [];
  for (const m of text.matchAll(strings)) {
    const value = m[1] ?? m[2] ?? m[3] ?? m[4];
    if (!value.match(utility)) continue;
    covered.push([m.index, m.index + m[0].length]);
    fields.set(value.replace(/\{[^}]*\}/g, ' ').replace(/\s+/g, ' ').trim(), file);
  }
  for (const m of text.matchAll(utility)) {
    assert.ok(covered.some(([from, to]) => m.index >= from && m.index < to),
      `${file}:${text.slice(0, m.index).split('\n').length}: a placeholder colour outside a class string is not measured`);
  }
}
assert.ok(fields.size > 10, `only ${fields.size} placeholder class strings found`);

// The command bar picks its theme in script: every `dark ? 'a' : 'b'` pair and `dark: 'a', light: 'b'` tone.
const bar = sources.find(([file]) => isCommandBar(file))[1];
const pairs = [
  ...bar.matchAll(/dark \? '([^']+)' : '([^']+)'/g),
  ...bar.matchAll(/dark: '([^']+)', light: '([^']+)'/g),
  ...bar.matchAll(/dark \? (?:'[^']*' : )?'([^']+)' : ''\) : '([^']+)'/g),
];
const themed = (i) => pairs.flatMap((p) => p[i].split(/\s+/));
const pick = (classes, pattern) => [...new Set(classes.filter((c) => pattern.test(c)))];
const barTheme = {
  dark: { fills: pick(themed(1), /^bg-[a-z]+-\d+(\/\d+)?$|^bg-white$/), classes: themed(1) },
  light: { fills: pick(themed(2), /^bg-[a-z]+-\d+(\/\d+)?$|^bg-white$/), classes: themed(2) },
};
// The "run" selection marks in the list are the only fills not written as a pair.
barTheme.dark.fills.push(...pick(['bg-zinc-800'], /./).filter((f) => !barTheme.dark.fills.includes(f)));
barTheme.light.fills.push(...pick(['bg-zinc-100'], /./).filter((f) => !barTheme.light.fills.includes(f)));
for (const theme of Object.values(barTheme)) assert.ok(theme.fills.length >= 7, `command bar fills: ${theme.fills}`);

// Its own cache: only a stylesheet is read here, and rewriting the shared one makes a later check in CI re-optimize
// and reload under its mounted page.
const server = await createServer({
  cacheDir: 'node_modules/.vite-low-contrast',
  server: { host: '127.0.0.1', port: 0 },
  optimizeDeps: { noDiscovery: true, include: [] },
});
let browser;
try {
  await server.listen();
  const response = await fetch(new URL('src/app.css?direct', server.resolvedUrls.local[0]));
  assert.equal(response.status, 200);
  const css = await response.text();
  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage();
  await page.setContent(`<html><head><style>${css}</style></head><body></body></html>`);

  const measure = (args) =>
    page.evaluate(({ dark, surfaces, cases }) => {
      document.documentElement.classList.toggle('dark', dark);
      const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
      // Paint the layers bottom-up, so translucent fills composite as they do on screen.
      const paint = (layers) => {
        for (const colour of layers) {
          ctx.fillStyle = colour;
          ctx.fillRect(0, 0, 1, 1);
        }
        return [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const luminance = (rgb) => {
        const [r, g, b] = rgb.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const out = [];
      for (const surface of surfaces) {
        for (const c of cases) {
          document.body.innerHTML = `<div class="${surface}"><div class="${c.wrap ?? ''}"><${c.tag} class="${c.classes}" placeholder="x"></${c.tag}></div></div>`;
          const el = document.body.querySelector(c.tag);
          const backdrop = [el.parentElement.parentElement, el.parentElement, el].map((e) => getComputedStyle(e).backgroundColor);
          const bg = paint(backdrop);
          const fg = paint([...backdrop, getComputedStyle(el, c.pseudo ?? null).color]);
          const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x);
          out.push({ ...c, surface, fg: fg.join(), bg: bg.join(), ratio: (hi + 0.05) / (lo + 0.05) });
        }
      }
      return out;
    }, args);

  const fail = [];
  const check = (results, min) => {
    for (const r of results) if (!(r.ratio >= min)) fail.push(`${r.ratio.toFixed(2)} < ${min}: ${r.label} on ${r.surface} (${r.fg} on ${r.bg})`);
  };
  const themes = { light: ['bg-white', 'bg-zinc-50'], dark: ['bg-zinc-900', 'bg-zinc-800', 'bg-zinc-950'] };

  for (const [name, surfaces] of Object.entries(themes)) {
    const dark = name === 'dark';
    const cases = [...fields].flatMap(([classes, file]) =>
      ['input', 'textarea'].map((tag) => ({ tag, classes, pseudo: '::placeholder', label: `${name} ${file} ${tag}` })));
    check(await measure({ dark, surfaces, cases }), 4.5);

    const { fills, classes } = barTheme[name];
    const under = dark ? ['bg-zinc-900', 'bg-zinc-950'] : ['bg-white', 'bg-zinc-50'];
    for (const [pattern, min, pseudo] of [
      [/^text-[a-z]+-\d+$/, 3, null],
      [/^placeholder-[a-z]+-\d+$/, 4.5, '::placeholder'],
    ]) {
      // Icons need 3:1; the notes and the hint need 4.5:1, which the node test pins by site.
      const colours = pick([...classes, ...(dark ? ['placeholder-zinc-400'] : ['placeholder-zinc-500'])], pattern)
        .filter((c) => !/-(100|900)$/.test(c));
      assert.ok(colours.length, `command bar ${name}: no ${pattern} colours`);
      const barCases = fills.flatMap((fill) =>
        colours.map((colour) => ({ tag: 'input', wrap: fill, classes: `bg-transparent ${colour}`, pseudo, label: `${name} command bar ${colour} on ${fill}` })));
      // In light the global rule forces the bar's input white, so the fill behind it is measured on a span.
      check(await measure({ dark, surfaces: under, cases: barCases.map((c) => (pseudo ? c : { ...c, tag: 'span' })) }), min);
    }
  }

  // The measurement must see a failing pair: an always-dark field keeps its own fill in dark, where no rule overrides.
  const [low] = await measure({ dark: true, surfaces: ['bg-zinc-900'], cases: [{ tag: 'input', classes: 'bg-zinc-900 placeholder-zinc-500', pseudo: '::placeholder' }] });
  assert.ok(low.ratio < 4.5, `the control pair must fail: ${JSON.stringify(low)}`);
  // And it must see app.css's light fill: the same classes in light are painted on white.
  const [forced] = await measure({ dark: false, surfaces: ['bg-zinc-900'], cases: [{ tag: 'input', classes: 'bg-zinc-900 placeholder-zinc-500', pseudo: '::placeholder' }] });
  assert.equal(forced.bg, '255,255,255', `light forces a white field: ${JSON.stringify(forced)}`);

  assert.deepEqual(fail, [], fail.join('\n'));
  console.log(`low contrast: ok (${fields.size} placeholder class strings, ${barTheme.light.fills.length}/${barTheme.dark.fills.length} command bar fills)`);
} finally {
  await browser?.close();
  await server.close();
}
