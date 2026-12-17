// portal#3420: the App attachments section of the memory Info tab, in real Chromium with the compiled app.css and the
// real component in the app shell's own row. At phone width every row's Detach button is reachable with the table
// unscrolled, no row's App cell runs under the pinned Actions cell, and the page itself does not scroll sideways.
// Synthetic rows: a very long App name, an App the viewer may not see, and an inactive attachment.
// Setup: pnpm exec playwright install chromium. Run: pnpm test:app-attachments-layout
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100)))));
// Only the reload Vite triggers on the first import of the harness; any other error is a real failure.
const RELOADED = /Execution context was destroyed/;

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
const failures = [];
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  for (const width of [390, 320, 639, 640, 1280]) {
    for (const dark of [false, true]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.route('**/__attachments_fixture*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>attachments</title>' }));
      for (let attempt = 0; ; attempt++) {
        try {
          await page.goto(new URL('/__attachments_fixture', origin).href);
          await page.evaluate(({ css, dark }) => {
            document.head.innerHTML = '';
            document.body.innerHTML = `<style>${css}</style><div id="app"></div>`;
            document.documentElement.classList.toggle('dark', dark);
            document.body.className = 'bg-white dark:bg-zinc-950';
          }, { css, dark });
          await page.evaluate(async () => { const m = await import('/src/lib/test/fixtures/app-attachments-harness.ts'); await m.mountAppAttachments(document.getElementById('app')); });
          break;
        } catch (e) {
          if (attempt >= 5 || !RELOADED.test(String(e))) throw e;
        }
      }
      await page.locator(`[data-testid="app-attachment-detach${width < 640 ? '-phone' : ''}"]`).first().waitFor();
      await frames(page);
      const label = `${width} ${dark ? 'dark' : 'light'}`;
      const got = await page.evaluate(() => {
        const scroller = document.querySelector('[data-testid="data-table-scroller"]');
        scroller.scrollLeft = 0;
        const box = scroller.getBoundingClientRect();
        const pin = scroller.querySelector('tbody td[data-pinned]')?.getBoundingClientRect() ?? null;
        const rows = [...scroller.querySelectorAll('tbody tr')].map((tr) => {
          const first = tr.querySelector('td');
          const inner = [...first.querySelectorAll('span, a, p, div, button')].map((el) => el.getBoundingClientRect().right);
          // Below `sm` the Actions column is hidden and the App cell carries its own Detach; from `sm` the column's button is the one.
          const btn = tr.querySelector(`[data-testid="app-attachment-detach${innerWidth < 640 ? '-phone' : ''}"]`).getBoundingClientRect();
          return { text: first.textContent.trim().slice(0, 30), contentRight: Math.max(...inner), btnLeft: btn.left, btnRight: btn.right };
        });
        return { scrollLeft: scroller.scrollLeft, left: box.left, right: box.right, pinLeft: pin?.left ?? null, rows, pageOverflow: document.documentElement.scrollWidth - window.innerWidth };
      });
      assert.equal(got.rows.length, 3, `${label}: precondition: three rows`);
      assert.equal(got.scrollLeft, 0, `${label}: precondition: the table is unscrolled`);
      if (got.pageOverflow > 0) failures.push(`${label}: the page scrolls sideways by ${got.pageOverflow}px`);
      for (const r of got.rows) {
        if (r.btnLeft < got.left - 0.5 || r.btnRight > got.right + 0.5) failures.push(`${label}: Detach on "${r.text}" is at ${r.btnLeft.toFixed(1)}-${r.btnRight.toFixed(1)}px, outside the table's ${got.left.toFixed(1)}-${got.right.toFixed(1)}px`);
        if (got.pinLeft !== null && r.contentRight > got.pinLeft + 0.5) failures.push(`${label}: "${r.text}" runs to ${r.contentRight.toFixed(1)}px, ${(r.contentRight - got.pinLeft).toFixed(1)}px under the pinned Actions cell at ${got.pinLeft.toFixed(1)}px`);
      }
      if (process.env.ATTACHMENTS_SHOTS) await page.screenshot({ path: `${process.env.ATTACHMENTS_SHOTS}/attachments-${width}-${dark ? 'dark' : 'light'}.png` });
      await page.close();
    }
  }
} finally { await browser?.close(); await server.close(); }
assert.deepEqual(failures, [], failures.join('\n'));
console.log('app attachments layout ok');
