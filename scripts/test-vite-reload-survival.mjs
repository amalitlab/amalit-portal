import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { NAVIGATION_FAILURE, ViteReloadError, watchViteReloads } from './lib/vite-reload-guard.mjs';
// portal#3582: the layout checks fail when Vite re-optimises dependencies and reloads the page while a fixture is
// still opening. This forces that reload on a real Vite server and a real page and pins three things:
//   control   a plain open dies on it (so the reload is real, and this check can fail),
//   survived  the same open through `reloads.openFixture` opens again and returns a working page,
//   still named  a reload under an assertion, after the open, is not survived: `explain` names it.
const server = await createServer({ cacheDir: 'node_modules/.vite-reload-survival', server: { host: '127.0.0.1', port: 0, watch: null }, logLevel: 'error' });
const reloads = watchViteReloads(server);
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  browser = await chromium.launch({ headless: true });
  const fixture = '<!doctype html><title>reload</title><script type="module" src="/@vite/client"></script><body><main id="app">ready</main></body>';
  const reload = () => server.environments.client.hot.send({ type: 'full-reload', path: '*' });
  // Opens a page, and (when `shouldReload()` says so) sends the reload while the page's `evaluate` is running.
  const make = async (shouldReload) => {
    const page = await browser.newPage();
    // Vite's client must be connected, or `hot.send` reaches nobody and the page never reloads (a false control failure).
    // A connection that never arrives fails the script after 15s instead of hanging it (portal#3591).
    let timer;
    const connected = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('the page never logged "[vite] connected" within 15s: Vite\'s client did not reach the dev server')), 15000);
      page.on('console', (m) => { if (m.text().includes('[vite] connected')) { clearTimeout(timer); resolve(); } });
    });
    connected.catch(() => {});
    try {
      await page.route('**/__reload_fixture', (route) => route.fulfill({ contentType: 'text/html', body: fixture }));
      await page.goto(new URL('/__reload_fixture', origin).href);
      await page.waitForFunction(() => document.readyState === 'complete');
      await connected;
      // The evaluate flags the page when it starts; the reload is sent only once it is running.
      const running = page.evaluate(() => new Promise((resolve) => { window.__evaluating = true; setTimeout(() => resolve('mounted'), 1500); }));
      await page.waitForFunction(() => window.__evaluating === true);
      if (shouldReload()) reload();
      await running;
    } catch (e) { await page.close().catch(() => {}); throw e; } finally { clearTimeout(timer); }
    return page;
  };

  // control: no guard, a reload under the open breaks it.
  const control = await make(() => true).then(() => null, (e) => e);
  assert.ok(control, 'control: a reload under a plain open must break it, and it did not');
  // portal#3591: the guard recognises a navigation by Playwright's English text. Pinned here against the installed Playwright:
  // an upgrade that rewords it fails this line, naming the cause, not a later control.
  assert.doesNotMatch(String(control.message), /never logged "\[vite\] connected"/, `control: the page never connected to Vite, so the reload never reached it: ${control.message}`);
  assert.match(String(control.message), NAVIGATION_FAILURE, `control: the installed Playwright words a navigation under an evaluate differently; update NAVIGATION_FAILURE in scripts/lib/vite-reload-guard.mjs. Got: ${control.message}`);

  // survived: the first attempt is reloaded, the second is not.
  let attempts = 0;
  const mark = reloads.mark();
  const page = await reloads.openFixture(() => make(() => (attempts += 1) === 1), { label: 'survival' });
  assert.equal(attempts, 2, 'the open must run again after the reload, and only once more');
  assert.equal(await page.locator('#app').textContent(), 'ready', 'the page that is returned must be a working one');
  assert.equal(reloads.explain(mark, 'leg'), undefined, 'a reload the open absorbed must not fail the leg');

  // still named: a reload after the open is the leg's.
  reload();
  const named = reloads.explain(mark, 'leg');
  assert.ok(named instanceof ViteReloadError, 'a reload under an assertion must still be named');
  await page.close();
  console.log('Vite reload survival PASS (control broke, open survived, later reload still named)');
} finally { try { await browser?.close(); } finally { await server.close(); } }
