// portal#3207: the command bar's argument hint is PAINTED in both themes. The DOM holds its text either way;
// in light, app.css gives the input a white fill, which covered the hint drawn under it. So the check compares
// pixels: the bar with the hint and with the hint hidden must differ, to the right of the typed text.
// Real Chromium, compiled app CSS, the real src/lib/components/CommandBar.svelte.
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:command-bar-hint          Screenshots: HINT_SHOTS=<dir>
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';
import { watchViteReloads } from './lib/vite-reload-guard.mjs';

const HARNESS = '/src/lib/test/fixtures/command-bar-harness.ts';
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-command-bar-hint',
  optimizeDeps: { entries: [HARNESS.slice(1)] },
  server: { host: '127.0.0.1', port: 0 },
  resolve: { alias: { $lib: resolve('src/lib'), '$app/navigation': resolve('src/lib/test/stubs/app-navigation.ts') } },
  plugins: [tailwindcss(), svelte()],
});
const reloads = watchViteReloads(server);
const runMark = reloads.mark();
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  if (process.env.HINT_SHOTS) await mkdir(process.env.HINT_SHOTS, { recursive: true });

  for (const theme of ['light', 'dark']) {
    const dark = theme === 'dark';
    let errors = [];
    // portal#3591: a Vite re-optimisation can reload the page while it opens; `openFixture` drops that page and opens again.
    const page = await reloads.openFixture(async () => {
      const opened = await browser.newPage({ viewport: { width: 640, height: 400 } });
      errors = [];
      try {
        opened.on('pageerror', (e) => errors.push(e.message));
        await opened.route('**/__command_bar_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Command bar fixture</title>' }));
        const response = await opened.goto(new URL('/__command_bar_fixture', origin).href);
        assert.equal(response?.status(), 200, `${theme}: the inert fixture document did not load`);
        await opened.evaluate(async ({ css, dark, harness }) => {
          document.head.innerHTML = `<style>${css}</style>`;
          document.documentElement.classList.toggle('dark', dark);
          document.body.className = dark ? 'bg-zinc-900 p-4' : 'bg-white p-4';
          document.body.innerHTML = '<div id="fixture"></div>';
          const h = await import(/* @vite-ignore */ harness);
          h.mountCommandBar(document.getElementById('fixture'), dark);
        }, { css, dark, harness: HARNESS });
      } catch (e) {
        await opened.close().catch(() => {});
        throw e;
      }
      return opened;
    }, { label: `command bar hint ${theme}` });
    const input = page.getByRole('combobox');
    await input.click();
    await input.pressSequentially('open ');
    const hint = page.locator('#fixture [aria-hidden="true"] > span:not(.invisible)').filter({ hasText: /\S/ });
    await hint.waitFor({ state: 'attached' });
    await page.evaluate(() => document.fonts.ready);

    const bar = page.locator('#fixture form > div').first();
    const shown = await bar.screenshot({ animations: 'disabled' });
    if (process.env.HINT_SHOTS) await writeFile(`${process.env.HINT_SHOTS}/command-bar-${theme}.png`, shown);
    const box = await hint.boundingBox();
    const barBox = await bar.boundingBox();
    const clickTarget = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.getAttribute('role'), { x: box.x + box.width / 2, y: box.y + box.height / 2 });
    await hint.evaluate((el) => (el.style.visibility = 'hidden'));
    const hidden = await bar.screenshot({ animations: 'disabled' });

    const diff = await page.evaluate(async (images) => {
      const [a, b] = await Promise.all(images.map(async (data) => {
        const img = new Image();
        img.src = `data:image/png;base64,${data}`;
        await img.decode();
        const ctx = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height }).getContext('2d');
        ctx.drawImage(img, 0, 0);
        return ctx.getImageData(0, 0, img.width, img.height);
      }));
      let count = 0;
      let left = Infinity;
      for (let i = 0; i < a.data.length; i += 4) {
        if (a.data[i] === b.data[i] && a.data[i + 1] === b.data[i + 1] && a.data[i + 2] === b.data[i + 2]) continue;
        count += 1;
        left = Math.min(left, (i / 4) % a.width);
      }
      return { count, left };
    }, [shown.toString('base64'), hidden.toString('base64')]);

    assert.equal(errors.length, 0, `${theme}: page errors: ${errors.join('; ')}`);
    assert.ok(diff.count > 50, `${theme}: the argument hint is not painted (${diff.count} pixels change when it is hidden)`);
    assert.ok(diff.left >= box.x - barBox.x - 1, `${theme}: paint starts at ${diff.left}px, before the hint at ${box.x - barBox.x}px`);
    assert.equal(clickTarget, 'combobox', `${theme}: a click on the hint does not reach the input`);
    console.log(`${theme}: hint painted (${diff.count} pixels)`);
    await page.close();
  }
  const reloaded = reloads.explain(runMark, 'command bar hint');
  if (reloaded) throw reloaded;
} catch (e) {
  throw reloads.explain(runMark, 'command bar hint', e);
} finally {
  await browser?.close();
  await server.close();
}
