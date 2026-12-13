// portal#3156 item 3 (follow-up to portal#3126): real Chromium, real Tab key, the compiled app.css. The tree keeps the row
// that holds focus mounted when it scrolls far out of the window, so that row is first or last in the DOM. jsdom has no
// sequential focus navigation, so it can only say Tab was not cancelled; this says where focus actually lands:
//   - forward Tab from the pinned last row (Load more nodes) reaches the control after the tree;
//   - Shift+Tab from it reaches the row above it in tree order, not the first mounted row.
// Setup: pnpm exec playwright install chromium   Run: pnpm test:tree-pinned-tab
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const MEM = 'mem-pinned';
const RELOADED = /Execution context was destroyed|navigation/i;
const ROWS = 120;
const row = (i) => { const loc = `r${String(i).padStart(3, '0')}`; return { id: `segment:${MEM}:${loc}`, loc, name: loc, description: null, nodeType: '', tags: [], seq: null, isRunnable: null, openThreads: 0, memoryId: MEM, hasNode: false }; };

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  for (const width of [390, 1280]) {
    const label = `${width}px`;
    const p = await browser.newPage({ viewport: { width, height: 844 } });
    await p.route('**/nodes/children*', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify({ rows: Array.from({ length: ROWS }, (_, i) => row(i)), hasMore: true, endCursor: 'c120', shadows: [] }) }));
    await p.route('**/__blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>tree</title>' }));
    for (let attempt = 0; ; attempt++) {
      try {
        await p.goto(new URL('/__blank', origin).href);
        await p.evaluate((css) => {
          document.head.innerHTML = '';
          try { localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree'); } catch {}
          document.body.innerHTML = `<style>${css}</style><main id="col" style="max-width:960px;margin:0 auto;padding:0 16px"></main><button id="after" type="button" style="margin:16px">After the tree</button>`;
        }, css);
        await p.evaluate(async (mem) => { (await import('/src/lib/test/fixtures/lazy-nodes-harness.ts')).mountLazyNodes(document.getElementById('col'), mem, null); }, MEM);
        break;
      } catch (e) {
        if (attempt >= 5 || !RELOADED.test(String(e))) throw e;
      }
    }
    const scrollTo = (top) => p.evaluate((t) => { document.querySelector('[data-testid="tree-scroller"]').scrollTop = t; }, top);
    // Load more is the last row; focus it at the bottom, then scroll to the top so it is pinned, far outside the window.
    const reachPinned = async () => {
      await p.waitForSelector('[data-testid="tree-list"] > li');
      await scrollTo(ROWS * 32);
      const more = p.getByRole('button', { name: /Load more/ });
      await more.waitFor();
      await more.focus();
      await scrollTo(0);
      // The window followed the scroll: the rows at the bottom are gone, only the pinned Load more remains from there.
      await p.waitForFunction(() => ![...document.querySelectorAll('[data-testid="tree-list"] > li')].some((li) => li.textContent.includes('r119')));
      await p.waitForFunction(() => /Load more/.test(document.activeElement?.getAttribute('aria-label') ?? '') && document.querySelector('[data-testid="tree-list"] > li:last-child') === document.activeElement.closest('li'));
    };

    await reachPinned();
    assert.equal(await p.locator('[data-testid="tree-list"] > li').filter({ hasText: 'r119' }).count(), 0, `${label}: the row above Load more is outside the window`);
    await p.keyboard.press('Tab');
    assert.equal(await p.evaluate(() => document.activeElement?.id), 'after', `${label}: Tab from the pinned last row reaches the control after the tree`);

    await scrollTo(0);
    await reachPinned();
    await p.keyboard.press('Shift+Tab');
    await p.waitForFunction(() => document.activeElement?.closest('li')?.textContent?.includes('r119'));
    assert.equal(await p.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Expand', `${label}: Shift+Tab from the pinned last row reaches the row above it`);
    await p.close();
    console.log(`ok ${label}: forward Tab leaves the tree after the pinned row, Shift+Tab reaches the row above`);
  }
} finally {
  await browser?.close();
  await server.close();
}
