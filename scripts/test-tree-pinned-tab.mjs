// portal#3156 (follow-up to portal#3126): real Chromium, real Tab key, the compiled app.css. The tree keeps the row
// that holds focus mounted when it scrolls far out of the window, so that row is first or last in the DOM. jsdom has no
// sequential focus navigation, so it can only say Tab was not cancelled; this says where focus actually lands:
//   - forward Tab from the pinned last row (Load more nodes) reaches the control after the tree;
//   - Shift+Tab from it reaches the row above it in tree order, not the first mounted row;
//   - Tab from a pinned row that nothing focusable follows (an empty folder's Collapse, last in the tree) leaves the
//     tree to the control after it, and the focused row is the very same node afterwards (never remounted by the probe).
// Setup: pnpm exec playwright install chromium   Run: pnpm test:tree-pinned-tab
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const MEM = 'mem-pinned';
const RELOADED = /Execution context was destroyed|navigation/i;
const ROWS = 120;
const row = (loc) => ({ id: `segment:${MEM}:${loc}`, loc, name: loc, description: null, nodeType: '', tags: [], seq: null, isRunnable: null, openThreads: 0, memoryId: MEM, hasNode: false });
const loc = (i) => `r${String(i).padStart(3, '0')}`;

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });

  async function open(width, top) {
    const p = await browser.newPage({ viewport: { width, height: 844 } });
    await p.route('**/nodes/children*', (route) => {
      const parent = new URL(route.request().url()).searchParams.get('parent');
      const body = parent ? { rows: [], hasMore: false, endCursor: null, shadows: [] } : top;
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify(body) });
    });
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
    await p.waitForSelector('[data-testid="tree-list"] > li');
    return p;
  }
  const scrollTo = (p, to) => p.evaluate((to) => { const s = document.querySelector('[data-testid="tree-scroller"]'); s.scrollTop = to === 'end' ? s.scrollHeight : to; }, to);
  // Scrolled to the top, the window has dropped the rows at the bottom, so the focused last row is only there pinned.
  const pinnedAtTop = async (p) => {
    await scrollTo(p, 0);
    await p.waitForFunction(() => ![...document.querySelectorAll('[data-testid="tree-list"] > li')].some((li) => li.textContent.includes('r119')));
  };

  for (const width of [390, 1280]) {
    const label = `${width}px`;

    // A: the last row is Load more nodes (more pages follow).
    const a = await open(width, { rows: Array.from({ length: ROWS }, (_, i) => row(loc(i))), hasMore: true, endCursor: 'c120', shadows: [] });
    const focusLoadMore = async () => {
      await scrollTo(a, 'end');
      const more = a.getByRole('button', { name: /Load more/ });
      await more.waitFor();
      await more.focus();
      await pinnedAtTop(a);
      await a.waitForFunction(() => /Load more/.test(document.activeElement?.getAttribute('aria-label') ?? '') && document.querySelector('[data-testid="tree-list"] > li:last-child') === document.activeElement.closest('li'));
    };
    await focusLoadMore();
    await a.keyboard.press('Tab');
    assert.equal(await a.evaluate(() => document.activeElement?.id), 'after', `${label}: Tab from the pinned last row reaches the control after the tree`);
    await scrollTo(a, 0);
    await focusLoadMore();
    await a.keyboard.press('Shift+Tab');
    await a.waitForFunction(() => document.activeElement?.closest('li')?.textContent?.includes('r119'));
    assert.equal(await a.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Expand', `${label}: Shift+Tab from the pinned last row reaches the row above it`);
    await a.close();

    // B: the last row is a folder that opened empty; only a row with no control follows its Collapse.
    const b = await open(width, { rows: [...Array.from({ length: ROWS }, (_, i) => row(loc(i))), row('zfolder')], hasMore: false, endCursor: null, shadows: [] });
    await scrollTo(b, 'end');
    await b.locator('[data-testid="tree-list"] > li', { hasText: 'zfolder' }).getByRole('button', { name: 'Expand' }).click();
    await b.getByText('No child nodes.').waitFor();
    const collapse = b.locator('[data-testid="tree-list"] > li', { hasText: 'zfolder' }).getByRole('button', { name: 'Collapse' });
    await collapse.focus();
    await collapse.evaluate((el) => { el.dataset.sameNode = 'yes'; });
    await pinnedAtTop(b);
    await b.waitForFunction(() => document.activeElement?.dataset.sameNode === 'yes');
    // The tree's keydown handler has run by the time the event reaches the document: the fallback must have left the
    // very same, still connected, still focused control in place (the probe never remounted the focused row).
    await b.evaluate(() => {
      const focused = document.activeElement;
      window.__after = null;
      document.addEventListener('keydown', () => { window.__after = { connected: focused.isConnected, active: document.activeElement === focused }; }, { once: true });
    });
    await b.keyboard.press('Tab');
    assert.equal(await b.evaluate(() => document.activeElement?.id), 'after', `${label}: Tab from a pinned row with no focusable follower leaves the tree`);
    assert.deepEqual(await b.evaluate(() => window.__after), { connected: true, active: true }, `${label}: the probe left the focused row's own node mounted and focused`);
    await b.close();
    console.log(`ok ${label}: forward Tab leaves the tree after a pinned row, Shift+Tab reaches the row above, the no-target fallback never remounts the focused row`);
  }
} finally {
  await browser?.close();
  await server.close();
}
