// portal#3678: with JavaScript off, cards, headings and labels stay legible in both OS colour schemes.
// The layout and the App grants page are rendered on the server (the same stubs as test-grants-filters), put into a page
// with the app's real CSS, and opened in real Chromium with scripting disabled. Computed colours are read from the page:
// the text colour of every heading and label inside a card against the first opaque background above it.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:no-js-dark
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startStubbedServer } from './lib/stubbed-vite-server.mjs';

const { server, origin } = await startStubbedServer();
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
  // WCAG relative luminance (sRGB threshold 0.04045).
  const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (top, under) => { const a = top[3]; return [0, 1, 2].map((i) => top[i] * a + under[i] * (1 - a)).concat(1); };
  // The colour behind an element: translucent backgrounds are composited down to the first opaque one (white at the root).
  const backdrop = (el) => {
    const layers = [];
    let base = [255, 255, 255, 1];
    for (let n = el; n; n = n.parentElement) { const c = rgba(getComputedStyle(n).backgroundColor); if (c[3] > 0.99) { base = c; break; } if (c[3] > 0) layers.push(c); }
    return layers.reduceRight((under, c) => over(c, under), base);
  };
  // The text colour as seen: its own alpha composited over what is behind it.
  const shown = (el, bg) => over(rgba(getComputedStyle(el).color), bg);
  const contrast = (fg, bg) => { const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x); return +((a + 0.05) / (b + 0.05)).toFixed(2); };
  // A control's own background over what is behind it.
  const backdropOwn = (el) => over(rgba(getComputedStyle(el).backgroundColor), backdrop(el.parentElement));
  const out = [];
  const cards = [...document.querySelectorAll('section, div')].filter((n) => /rounded-xl/.test(n.className?.toString?.() ?? '') && /border/.test(n.className.toString()));
  const seen = new Set();
  for (const card of cards) {
    for (const el of card.querySelectorAll('h2, h3, label, legend')) {
      if (seen.has(el) || !(el.textContent ?? '').trim() || el.getClientRects().length === 0) continue;
      seen.add(el);
      const bg = backdrop(el); const fg = shown(el, bg);
      const size = parseFloat(getComputedStyle(el).fontSize); const bold = parseInt(getComputedStyle(el).fontWeight, 10) >= 700;
      out.push({ text: el.textContent.trim().slice(0, 30), tag: el.tagName, ratio: contrast(fg, bg), large: size >= 24 || (size >= 18.66 && bold) });
    }
  }
  // Form controls are styled by hand-written rules keyed on the missing `dark` class, so check them too. The selector is
  // the CSS rule's: every input but submit, button, checkbox, radio and file (hidden ones draw nothing and are filtered out).
  const controls = [...document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=file]), select, textarea')]
    .filter((el) => el.getClientRects().length > 0)
    .map((el) => { const bg = backdropOwn(el); const fg = shown(el, bg); return { text: `${el.tagName} ${el.getAttribute('name') ?? ''}`, ratio: contrast(fg, bg), bgLum: lum(bg) }; });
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
      // Only the grants page has form controls (its filters); the home page has none, so a count is required there alone.
      assert.ok(which !== 'grants' || m.controls.length >= 1, `${which}, ${scheme}: found form controls`);
      // On the card's scheme in both directions: a light control on a dark card and a dark control on a light card fail.
      assert.deepEqual(m.controls.filter((c) => c.ratio < 4.5 || (m.cardLum < 0.2) !== (c.bgLum < 0.2)), [], `${which}, ${scheme}: form controls are legible and on the card's scheme`);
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
  // The controls keep their light default too: were the no-script rule to match with scripting on, a light-theme reader
  // would get a dark control on a light card (the grants page has filters to read).
  const control = await page.evaluate(() => { const el = document.querySelector('input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=submit]):not([type=button]):not([type=file]), select, textarea'); return el ? getComputedStyle(el).backgroundColor : null; });
  assert.match(control ?? '', /255, 255, 255/, `scripting on: a form control keeps its light background (control is ${control})`);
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
