// #3770: the closed table header names the active saved view, and a long name must not widen the toggle past its column
// or wrap the header at a phone width. jsdom has no layout engine, so this is real Chromium, like
// test-usage-toolbar-layout: the real DataTable is mounted through Vite with the compiled app.css, in the 308px column a
// 390px viewport leaves.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:table-view-toggle-layout
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const LIST_KEY = 'test:inner-layers';
const LONG = 'Every memory the platform team owns that was edited in the last quarter and is not yet reviewed by anyone';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });

  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 844 } });
    await page.route('**/__table_view_toggle_fixture*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>test-table-view-toggle-layout</title>' }));
    const response = await page.goto(new URL('/__table_view_toggle_fixture', origin).href);
    assert.equal(response?.status(), 200, 'fixture document was not served inert');
    await page.evaluate(([css, key, name]) => {
      localStorage.setItem(`hadron:views:v1:${key}`, JSON.stringify([{
        id: 'v1', listKey: key, name, view: { columnVisibility: { id: false } }, isDefault: true,
        createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z',
      }]));
      document.head.innerHTML = '';
      document.body.innerHTML = `<style>${css}</style><main id="col"></main>`;
    }, [css, LIST_KEY, LONG]);
    const colWidth = width === 390 ? 308 : 1000;
    await page.addStyleTag({ content: `#col { width: ${colWidth}px; margin: 40px; }` });
    await page.evaluate(async () => {
      const { mountTableWithView } = await import('/src/lib/test/fixtures/table-frame-view-harness.ts');
      mountTableWithView(document.getElementById('col'));
    });
    await page.waitForSelector('[data-testid="table-header-view"]');

    const measure = () => page.evaluate(() => {
      const t = document.querySelector('[data-testid="table-header-toggle"]');
      const v = document.querySelector('[data-testid="table-header-view"]');
      const b = t.getBoundingClientRect();
      const col = document.getElementById('col').getBoundingClientRect();
      return {
        scrollWidth: document.documentElement.scrollWidth,
        toggleRight: b.right, colRight: col.right, toggleHeight: b.height,
        cut: v.scrollWidth > v.clientWidth, expanded: t.getAttribute('aria-expanded'),
        headerHidden: document.querySelector('[data-testid="table-header"]').hidden,
        title: t.getAttribute('title'),
      };
    });
    const got = await measure();
    const label = `${width}px`;
    assert.equal(got.scrollWidth, width, `${label}: page overflows (${got.scrollWidth})`);
    assert.ok(got.toggleRight <= got.colRight + 0.5, `${label}: toggle runs past its column (${got.toggleRight} > ${got.colRight})`);
    assert.ok(got.toggleHeight < 40, `${label}: toggle wraps (${got.toggleHeight}px high)`);
    assert.ok(got.cut, `${label}: the long name is not cut with an ellipsis`);
    assert.equal(got.title, LONG, `${label}: the full name is not in the title`);
    assert.equal(got.expanded, 'false', `${label}: the header opened by itself`);
    assert.ok(got.headerHidden, `${label}: the panel is showing`);

    // The check must fail without the fix: without truncation the toggle outgrows the column.
    const mutant = await page.addStyleTag({ content: '[data-testid="table-header-view"] { overflow: visible !important; text-overflow: clip !important; }' });
    if (width === 390) {
      const m = await measure();
      assert.ok(m.cut === false || m.toggleRight > m.colRight || m.scrollWidth > width, 'the no-truncation mutant must show');
    }
    await mutant.evaluate((el) => el.remove());
    console.log(JSON.stringify({ width, ...got }));
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
