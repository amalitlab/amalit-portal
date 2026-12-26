// portal#3678: with JavaScript off, cards, headings and labels stay legible in both OS colour schemes.
// The layout and the App grants page are rendered on the server (the same stubs as test-grants-filters), put into a page
// with the app's real CSS, and opened in real Chromium with scripting disabled. Computed colours are read from the page:
// the text colour of every heading and label inside a card against the first opaque background above it.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:no-js-dark
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const STUBS = {
  '$app/stores': '/src/lib/test/stubs/app-stores.ts',
  '$app/navigation': '/src/lib/test/stubs/app-navigation.ts',
  '$app/state': '/src/lib/test/stubs/app-state.ts',
  '$app/forms': '/src/lib/test/stubs/app-forms-browser.ts',
  '$app/environment': '/src/lib/test/stubs/app-environment.ts',
  '$env/dynamic/public': '/src/lib/test/stubs/env-dynamic-public.ts',
};

const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  optimizeDeps: { exclude: ['sveltekit-superforms'] },
  resolve: { alias: [{ find: /^\$app\/forms$/, replacement: fileURLToPath(new URL('../src/lib/test/stubs/app-forms-browser.ts', import.meta.url)) }] },
  plugins: [{
    name: 'stub-app-modules',
    enforce: 'pre',
    transform(code) {
      if (!/from ['"]\$(app|env)\//.test(code)) return null;
      let out = code;
      for (const [mod, stub] of Object.entries(STUBS)) out = out.replaceAll(`from '${mod}'`, `from '${stub}'`).replaceAll(`from "${mod}"`, `from '${stub}'`);
      return out;
    },
  }],
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const cssRes = await fetch(new URL('src/app.css?direct', origin));
assert.ok(cssRes.ok, `the app CSS loads (${cssRes.status})`);
const css = await cssRes.text();
assert.match(css, /scripting/, 'the app CSS carries the no-script rule');
const browser = await chromium.launch({ headless: true });

// The layout around a page, as SvelteKit serves it before any script runs.
async function documentHtml(which) {
  const { render } = await server.ssrLoadModule('svelte/server');
  const { createRawSnippet } = await server.ssrLoadModule('svelte');
  const { default: Layout } = await server.ssrLoadModule('/src/routes/+layout.svelte');
  const { setStubPage } = await server.ssrLoadModule('/src/lib/test/stubs/app-stores.ts');
  let inner;
  if (which === 'grants') {
    setStubPage('https://example.test/app/apps/app-example/grants', { appId: 'app-example' });
    const { default: Page } = await server.ssrLoadModule('/src/routes/app/apps/[appId]/grants/Page.harness.svelte');
    const { grantsFilterData } = await server.ssrLoadModule('/src/lib/test/fixtures/grants-filters-data.ts');
    inner = render(Page, { props: { data: grantsFilterData(), form: null } }).body;
  } else {
    setStubPage('https://example.test/', {});
    const { default: Page } = await server.ssrLoadModule('/src/routes/+page.svelte');
    inner = render(Page, { props: { data: {} } }).body;
  }
  const children = createRawSnippet(() => ({ render: () => `<div>${inner}</div>` }));
  const body = render(Layout, { props: { data: { user: null }, children } }).body;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style></head><body><div style="display: contents">${body}</div></body></html>`;
}

// Contrast of a colour pair, read in the page (canvas turns any CSS colour into sRGB).
function measure() {
  const ctx = document.createElement('canvas').getContext('2d');
  const rgba = (c) => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const backdrop = (el) => { for (let n = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0.99) return c; } return [255, 255, 255, 1]; };
  const out = [];
  const cards = [...document.querySelectorAll('section, div')].filter((n) => /rounded-xl/.test(n.className?.toString?.() ?? '') && /border/.test(n.className.toString()));
  const seen = new Set();
  for (const card of cards) {
    for (const el of card.querySelectorAll('h2, h3, label, legend')) {
      if (seen.has(el) || !(el.textContent ?? '').trim() || el.getClientRects().length === 0) continue;
      seen.add(el);
      const fg = rgba(getComputedStyle(el).color); const bg = backdrop(el);
      const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x);
      const size = parseFloat(getComputedStyle(el).fontSize); const bold = parseInt(getComputedStyle(el).fontWeight, 10) >= 700;
      out.push({ text: el.textContent.trim().slice(0, 30), tag: el.tagName, ratio: +((a + 0.05) / (b + 0.05)).toFixed(2), large: size >= 24 || (size >= 18.66 && bold) });
    }
  }
  // Form controls are styled by hand-written rules keyed on the missing `dark` class, so check them too.
  const controls = [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]), select, textarea')]
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => { const fg = rgba(getComputedStyle(el).color); const bg = rgba(getComputedStyle(el).backgroundColor); const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return { text: `${el.tagName} ${el.getAttribute('name') ?? ''}`, ratio: +((a + 0.05) / (b + 0.05)).toFixed(2), bgLum: lum(bg) }; });
  return { rows: out, controls, chromeLum: lum(backdrop(document.querySelector('nav'))), cardLum: lum(backdrop(cards[0])) };
}

let failed = false;
try {
  for (const which of ['grants', 'home']) {
    const html = await documentHtml(which);
    for (const scheme of ['dark', 'light']) {
      const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, javaScriptEnabled: false, colorScheme: scheme });
      const page = await context.newPage();
      await page.setContent(html);
      assert.equal(await page.evaluate(() => document.documentElement.className), '', `${which}, ${scheme}: no script, so no class on <html>`);
      const m = await page.evaluate(measure);
      assert.ok(m.rows.length >= 3, `${which}, ${scheme}: found the card headings and labels (${m.rows.length})`);
      const weak = m.rows.filter((r) => r.ratio < (r.large ? 3 : 4.5));
      assert.deepEqual(weak, [], `${which}, ${scheme}: every heading and label in a card is legible`);
      assert.ok(which !== 'grants' || m.controls.length >= 1, `${which}, ${scheme}: found form controls`);
      assert.deepEqual(m.controls.filter((c) => c.ratio < 4.5 || (m.cardLum < 0.2 && c.bgLum > 0.2)), [], `${which}, ${scheme}: form controls are legible and on the card's scheme`);
      // One scheme: the nav and the cards agree (a dark nav with a white card is the defect).
      assert.ok((m.chromeLum < 0.2) === (m.cardLum < 0.2), `${which}, ${scheme}: the nav and the cards are one scheme (nav ${m.chromeLum.toFixed(2)}, card ${m.cardLum.toFixed(2)})`);
      await context.close();
      console.log(`ok: no-script ${which} page legible with the OS in ${scheme} (${m.rows.length} headings and labels)`);
    }
  }
  // With scripting ON the new rule must not match: before the script sets the class, a card keeps its light default.
  // That white-card-on-dark-wrapper state is the brief moment before hydration, kept as it was (not a state to aim for).
  const html = await documentHtml('grants');
  const on = await browser.newContext({ viewport: { width: 1200, height: 900 }, javaScriptEnabled: true, colorScheme: 'dark' });
  const page = await on.newPage();
  await page.route('**/__page', (r) => r.fulfill({ contentType: 'text/html', body: html }));
  await page.goto(new URL('/__page', origin).href, { waitUntil: 'commit' });
  await page.waitForSelector('h2');
  const bg = await page.evaluate(() => getComputedStyle(document.querySelector('h2').parentElement).backgroundColor);
  assert.match(bg, /255, 255, 255/, `scripting on: the dark: styles still wait for the class (card is ${bg})`);
  await on.close();
  console.log('ok: with scripting on, nothing changed');
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
