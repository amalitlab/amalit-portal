// portal#3611: the clamped block of described words, in real Chromium with the compiled CSS and the real component. jsdom has no
// layout, so three things only this can see: the focus ring is not cut off by a table cell that clips (the claim #3609 made and
// pinned only as class names), a real column resize makes a short block a tab stop and a long one stop being one, and focus is
// not lost when the block under it stops overflowing (the decision: it stays a stop while it has focus).
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { watchViteReloads } from './lib/vite-reload-guard.mjs';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
const reloads = watchViteReloads(server);
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const cssUrl = new URL('src/app.css?direct', origin);
  const cssResponse = await fetch(cssUrl);
  assert(cssResponse.ok, `CSS request failed: ${cssResponse.status} ${cssUrl}`);
  const css = await cssResponse.text();
  browser = await chromium.launch({ headless: true });

  // One leg: a cell as the DataTable draws it (relative, overflow-hidden, padded, in a fixed-layout table inside a scroller),
  // with the real component mounted in it. `args.padding` is the cell's padding classes, `args.width` its column's width.
  const openLeg = (label, theme, args) =>
    reloads.openFixture(
      async () => {
        const page = await browser.newPage({ viewport: { width: 1000, height: 700 } });
        try {
          await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Described words</title>' }));
          await page.goto(new URL('/__blank', origin).href);
          await page.evaluate(
            async ({ css, theme, args }) => {
              const style = document.createElement('style');
              style.textContent = css;
              document.head.append(style);
              document.documentElement.classList.toggle('dark', theme === 'dark');
              document.body.className = theme === 'dark' ? 'bg-zinc-900' : 'bg-white';
              const { mountDescribedWords } = await import('/src/lib/test/fixtures/described-words-harness.ts');
              document.body.innerHTML =
                `<button id="before">Before</button><div id="scroll" style="overflow:auto;margin-top:40px;width:${args.width}px"><table class="table-fixed w-full"><tbody><tr>` +
                `<td id="cell" class="relative overflow-hidden [overflow-wrap:anywhere] border-r ${args.padding}"><div id="host" class="min-w-0 max-w-full [overflow-wrap:anywhere]"></div></td>` +
                `</tr></tbody></table></div><button id="after">After</button>`;
              mountDescribedWords(document.getElementById('host'), { words: args.words, rowLabel: 'Acme, requested 21 Dec 2026' });
              await new Promise((r) => setTimeout(r, 250));
            },
            { css, theme, args },
          );
          return page;
        } catch (e) {
          await page.close().catch(() => {});
          throw e;
        }
      },
      { label },
    );

  const LONG = 'Read the Sentry logs of the project\n'.repeat(40);
  const SHORT = 'Read the logs';
  /** Run one leg: open it, run `body(page)`, and let a Vite reload that landed under it explain a failure. */
  const leg = async (label, theme, args, body) => {
    const mark = reloads.mark();
    const page = await openLeg(label, theme, args);
    let failure;
    try {
      await body(page);
    } catch (e) {
      failure = e;
    } finally {
      await page.close();
    }
    const explained = reloads.explain(mark, label, failure);
    if (explained) throw explained;
  };
  const block = (page) => page.evaluate(() => {
    const el = document.querySelector('[data-testid="described-words"]');
    return { tabindex: el.getAttribute('tabindex'), focused: document.activeElement === el, scrollH: el.scrollHeight, clientH: el.clientHeight };
  });
  // The cell clips at its padding box (inside its border), so that is the box the ring must lie in.
  const ringInside = (page) => page.evaluate(() => {
    const el = document.querySelector('[data-testid="described-words"]');
    const cellEl = document.getElementById('cell');
    const cell = cellEl.getBoundingClientRect();
    const pad = { left: cell.left + cellEl.clientLeft, top: cell.top + cellEl.clientTop };
    pad.right = pad.left + cellEl.clientWidth;
    pad.bottom = pad.top + cellEl.clientHeight;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const grow = parseFloat(cs.outlineWidth) + parseFloat(cs.outlineOffset);
    return {
      outline: `${cs.outlineStyle} ${cs.outlineWidth} offset ${cs.outlineOffset}`,
      inside: r.left - grow >= pad.left && r.top - grow >= pad.top && r.right + grow <= pad.right && r.bottom + grow <= pad.bottom,
      // Two 1x1 points for the pixel probe: on the ring (above the block, between its offset and its width), and plain page.
      ring: { x: Math.floor(r.left) + 20, y: Math.floor(r.top) - 3 },
      plain: { x: Math.floor(r.left) + 20, y: Math.floor(r.top) - 14 },
    };
  });
  /** One pixel of the page as it is painted, as the PNG's bytes: two equal pixels are equal bytes. */
  const pixel = async (page, { x, y }) => (await page.screenshot({ clip: { x, y, width: 1, height: 1 } })).toString('base64');
  /** Is the ring painted, as opposed to clipped away: the pixel on it differs from plain page. */
  const ringPainted = async (page, ring) => (await pixel(page, ring.ring)) !== (await pixel(page, ring.plain));

  for (const theme of ['light', 'dark']) {
    // 1. The ring lies inside the padding of a cell that clips. The control: a cell with no padding does cut it, so the check can fail.
    await leg(`${theme}/ring/padded cell`, theme, { padding: 'px-4 py-2.5', width: 300, words: LONG }, async (page) => {
      await page.keyboard.press('Tab'); // the button before
      await page.keyboard.press('Tab'); // the block
      const b = await block(page);
      assert(b.focused && b.scrollH > b.clientH, `${theme}: the block that overflows is reached by Tab: ${JSON.stringify(b)}`);
      const ring = await ringInside(page);
      console.log(`${theme}/ring: ${JSON.stringify(ring)}`);
      assert.match(ring.outline, /^solid 2px offset 2px$/, `${theme}: the ring is one 2px ring offset 2px`);
      assert(ring.inside, `${theme}: the ring is cut off by the cell that clips`);
      assert(await ringPainted(page, ring), `${theme}: the pixel on the ring is the page's own, so the ring is not painted`);
    });
    await leg(`${theme}/ring/no padding (control)`, theme, { padding: 'px-0 py-0', width: 300, words: LONG }, async (page) => {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      const ring = await ringInside(page);
      console.log(`${theme}/ring control: ${JSON.stringify(ring)}`);
      assert(!ring.inside, `${theme}: the control (a cell with no padding) must cut the ring, or the check proves nothing`);
      assert(!(await ringPainted(page, ring)), `${theme}: the control's ring must be clipped away in Chromium, or the arithmetic above proves nothing`);
    });
  }

  // The theme has no effect on layout, so the resize and focus legs run once.
  for (const theme of ['light']) {

    // 2. A real column resize: a block that fits is no stop; narrowed so that it wraps past the clamp it becomes one; widened it stops.
    await leg(`${theme}/resize`, theme, { padding: 'px-4 py-2.5', width: 600, words: 'Read the Sentry logs of the project and then the traces\n'.repeat(4) }, async (page) => {
      assert.equal((await block(page)).tabindex, null, `${theme}: a block that fits is not a tab stop`);
      await page.evaluate(() => { document.getElementById('scroll').style.width = '120px'; });
      await page.waitForFunction(() => document.querySelector('[data-testid="described-words"]').getAttribute('tabindex') === '0', null, { timeout: 5000 });
      const narrow = await block(page);
      assert(narrow.scrollH > narrow.clientH, `${theme}: narrowed, the block overflows: ${JSON.stringify(narrow)}`);
      await page.evaluate(() => { document.getElementById('scroll').style.width = '600px'; });
      await page.waitForFunction(() => !document.querySelector('[data-testid="described-words"]').hasAttribute('tabindex'), null, { timeout: 5000 });
    });

    // 3. Focus is not lost when the block under it stops overflowing: it stays a stop while it has focus, and goes once focus leaves.
    await leg(`${theme}/focus kept`, theme, { padding: 'px-4 py-2.5', width: 120, words: 'Read the Sentry logs of the project and then the traces\n'.repeat(4) }, async (page) => {
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      assert((await block(page)).focused, `${theme}: the block that overflows has focus`);
      await page.evaluate(() => { document.getElementById('scroll').style.width = '600px'; });
      await page.waitForFunction(() => { const el = document.querySelector('[data-testid="described-words"]'); return el.scrollHeight <= el.clientHeight; }, null, { timeout: 5000 });
      await page.waitForTimeout(250); // the observer has had its turn
      const kept = await block(page);
      assert(kept.focused && kept.tabindex === '0', `${theme}: focus must stay on a block that stopped overflowing: ${JSON.stringify(kept)}`);
      await page.keyboard.press('Tab'); // focus leaves for the button after
      await page.waitForFunction(() => !document.querySelector('[data-testid="described-words"]').hasAttribute('tabindex'), null, { timeout: 5000 });
      const gone = await block(page);
      assert(!gone.focused && gone.tabindex === null, `${theme}: once focus has left, a block with nothing to scroll is no stop: ${JSON.stringify(gone)}`);
    });
  }
} finally {
  await browser?.close();
  await server.close();
}
