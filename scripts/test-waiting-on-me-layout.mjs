// portal#3407: on Waiting on me at phone width the question title link ends left of the pinned Answer cell
// (with the table unscrolled), and at 1280px the title column keeps its 340px. Real Chromium with the compiled
// app.css, the real page in the app shell's own row, synthetic rows (one title needs several lines, one has no break).
// Setup: pnpm exec playwright install chromium. Run: pnpm test:waiting-on-me-layout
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
  // 639 and 640 are the `sm` breakpoint: 639 is the last phone width, 640 the first with the desktop layout.
  for (const width of [390, 320, 639, 640, 1280]) {
    for (const dark of [false, true]) {
      const page = await browser.newPage({ viewport: { width, height: 900 } });
      await page.route('**/__waiting_fixture*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>waiting</title>' }));
      // The first import of the harness makes Vite re-optimize dependencies and reload the page; a setup that a reload interrupts starts again.
      for (let attempt = 0; ; attempt++) {
        try {
          await page.goto(new URL('/__waiting_fixture', origin).href);
          await page.evaluate(({ css, dark }) => {
            document.head.innerHTML = '';
            document.body.innerHTML = `<style>${css}</style><div id="app"></div>`;
            document.documentElement.classList.toggle('dark', dark);
            document.body.className = 'bg-white dark:bg-zinc-950';
          }, { css, dark });
          await page.evaluate(async () => { const m = await import('/src/lib/test/fixtures/waiting-on-me-harness.ts'); m.mountWaiting(document.getElementById('app')); });
          break;
        } catch (e) {
          if (attempt >= 5 || !RELOADED.test(String(e))) throw e;
        }
      }
      await page.locator('tbody a').first().waitFor();
      await frames(page);
      const label = `${width} ${dark ? 'dark' : 'light'}`;
      const got = await page.evaluate(() => {
        const scroller = document.querySelector('[data-testid="data-table-scroller"]');
        scroller.scrollLeft = 0;
        const firstCell = scroller.querySelector('tbody td:first-child');
        const cellStyle = getComputedStyle(firstCell);
        const pin = scroller.querySelector('tbody td[data-pinned]').getBoundingClientRect();
        const links = [...scroller.querySelectorAll('tbody td:first-child a')];
        return {
          scrollLeft: scroller.scrollLeft,
          pinLeft: pin.left,
          titleColumn: scroller.querySelector('thead th').getBoundingClientRect().width,
          // The title cap is measured against the @container wrapper, so the wrapper must be exactly as wide as the scroller.
          // null when the page lost its wrapper: reported as a failure below, not thrown here.
          wrapperWidth: scroller.closest('.\\@container')?.getBoundingClientRect().width ?? null,
          // What a title may use on desktop: the cell less its horizontal padding and its right border (measured, not a number).
          cellContent: firstCell.getBoundingClientRect().width - parseFloat(cellStyle.paddingLeft) - parseFloat(cellStyle.paddingRight) - parseFloat(cellStyle.borderRightWidth),
          titleMaxWidth: getComputedStyle(firstCell.querySelector('a').parentElement).maxWidth,
          scrollerWidth: scroller.getBoundingClientRect().width,
          links: links.map((a) => ({ text: a.textContent.slice(0, 24), lines: [...a.getClientRects()].map((r) => r.right), width: a.getBoundingClientRect().width })),
        };
      });
      assert.equal(got.links.length, 3, `${label}: precondition: three title links`);
      assert.equal(got.scrollLeft, 0, `${label}: precondition: the table is unscrolled`);
      if (got.wrapperWidth === null) failures.push(`${label}: the table has no @container wrapper, so the title cap has nothing to measure against`);
      else if (Math.abs(got.wrapperWidth - got.scrollerWidth) > 0.5) failures.push(`${label}: the container is ${got.wrapperWidth}px but the scroller ${got.scrollerWidth}px`);
      if (width < 640) {
        for (const l of got.links) {
          // Every line box, not only the first: a wrapped link's last line is as wide as any.
          const right = Math.max(...l.lines);
          if (right > got.pinLeft - 0.5) failures.push(`${label}: "${l.text}" ends at ${right.toFixed(1)}px, ${(right - got.pinLeft).toFixed(1)}px under the pinned Answer cell at ${got.pinLeft.toFixed(1)}px`);
        }
      } else {
        if (Math.abs(got.titleColumn - 340) > 0.5) failures.push(`${label}: the title column is ${got.titleColumn}px, not 340px`);
        // Desktop: the cap does not apply. At 640px the cap would still exceed the 340px column, so the width alone cannot tell, the computed value can.
        if (got.titleMaxWidth !== 'none') failures.push(`${label}: the title wrapper has max-width ${got.titleMaxWidth}, not none (the phone cap must not reach ${width}px)`);
        // A title uses the whole content width of its column, measured from the cell.
        if (!got.links.some((l) => Math.abs(l.width - got.cellContent) <= 0.5)) failures.push(`${label}: no title link uses the column's content width ${got.cellContent}px (widest ${Math.max(...got.links.map((l) => l.width))}px)`);
      }
      if (process.env.WAITING_SHOTS) await page.screenshot({ path: `${process.env.WAITING_SHOTS}/waiting-${width}-${dark ? 'dark' : 'light'}.png` });
      await page.close();
    }
  }
} finally { await browser?.close(); await server.close(); }
assert.deepEqual(failures, [], failures.join('\n'));
console.log('waiting on me layout ok');
