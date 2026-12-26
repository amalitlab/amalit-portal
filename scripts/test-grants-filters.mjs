// portal#3668: the App grants page's "Show grants on this page" filter narrows the table in a real browser.
// Real Chromium on the real grants page (harness: src/lib/test/fixtures/grants-filters-harness.ts), four rows:
// two waiting, one revoked, one approved by the viewer. Two entries, as SvelteKit serves it: mounted fresh, and
// server-rendered then hydrated. Legs: all shows four; Pending shows the two waiting; Approved by me shows the one;
// back to All shows four.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:grants-filters
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { startStubbedServer } from './lib/stubbed-vite-server.mjs';

// Only the cold-start navigation race is retried; a Svelte error such as effect_orphan is a real failure.
const MOUNT_RETRYABLE = /Execution context was destroyed/i;

const { server, origin } = await startStubbedServer();
const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
const browser = await chromium.launch({ headless: true });

// The page as SvelteKit serves it: rendered on the server (with the same stubs), then hydrated in the browser.
async function serverHtml() {
  const { render } = await server.ssrLoadModule('svelte/server');
  const { default: Page } = await server.ssrLoadModule('/src/routes/app/apps/[appId]/grants/Page.harness.svelte');
  const { grantsFilterData } = await server.ssrLoadModule('/src/lib/test/fixtures/grants-filters-data.ts');
  return render(Page, { props: { data: grantsFilterData(), form: null } }).body;
}

async function mount(page, html) {
  await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body></body>' }));
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(new URL('/__blank', origin).href);
      await page.addStyleTag({ content: css });
      await page.evaluate(async (h) => {
        await import('/src/lib/test/fixtures/grants-filters-harness.ts');
        if (h) window.__hydrateGrantsPage(h); else window.__mountGrantsPage();
      }, html);
      return;
    } catch (e) {
      if (attempt >= 3 || !MOUNT_RETRYABLE.test(String(e))) throw e;
      console.log(`retry cold Vite mount ${attempt + 1}: ${String(e).split('\n')[0]}`);
    }
  }
}

let failed = false;
try {
  const ssr = await serverHtml();
  for (const mode of ['mounted', 'server-rendered then hydrated']) {
    const context = await browser.newContext({ viewport: { width: 1200, height: 900 } });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    // Svelte reports a hydration mismatch through the console, not as a page error.
    page.on('console', (m) => { if ((m.type() === 'error' || m.type() === 'warning') && !/Download the React|favicon/i.test(m.text())) errors.push(`console ${m.type()}: ${m.text()}`); });
    await mount(page, mode === 'mounted' ? null : ssr);
    // A row is named by the status line it shows: waiting (pending), revoked, approved.
    const rows = () => page.evaluate(() => [...document.querySelectorAll('tbody tr')].map((tr) => (/Waiting for approval/.test(tr.textContent ?? '') ? 'waiting' : /Revoked at/.test(tr.textContent ?? '') ? 'revoked' : /Approved on/.test(tr.textContent ?? '') ? 'approved' : '?')));
    const choose = async (value, count) => {
      await page.selectOption('select[aria-label="Show grants on this page"]', value);
      await page.waitForFunction((n) => document.querySelectorAll('tbody tr').length === n, count, { timeout: 5000 }).catch(() => {});
    };
    assert.deepEqual(await rows(), ['waiting', 'revoked', 'approved', 'waiting'], `${mode}: all`);
    await choose('pending', 2);
    assert.deepEqual(await rows(), ['waiting', 'waiting'], `${mode}: pending`);
    await choose('mine', 1);
    assert.deepEqual(await rows(), ['approved'], `${mode}: mine`);
    await choose('all', 4);
    assert.deepEqual(await rows(), ['waiting', 'revoked', 'approved', 'waiting'], `${mode}: all again`);
    assert.deepEqual(errors, [], `${mode}: no page errors`);
    await context.close();
    console.log(`ok: the page filter narrows the table in Chromium (${mode})`);
  }
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  await server.close();
}
process.exit(failed ? 1 : 0);
