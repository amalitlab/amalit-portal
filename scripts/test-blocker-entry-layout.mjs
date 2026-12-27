// amalit-portal#3691: an opened Blockers entry stays inside its column. Controlled component fixture only (ProjectTable on a
// stubbed router); a signed-in page with seeded blockers belongs to QA.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const stub = (code) => code.replace(/from '\$app\/navigation'/g, "from '$lib/test/stubs/app-navigation'").replace(/from '\$app\/stores'/g, "from '$lib/test/stubs/app-stores'");
const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, plugins: [{ name: 'blocker-layout-stubs', enforce: 'pre', transform(code, id) {
  return /src\/lib\/(components|table)\/.*\.(svelte|ts)$/.test(id) && /\$app\/(navigation|stores)/.test(code) ? stub(code) : null;
} }] });
const party = (n, urn) => ({ id: `u-${n}-long-id`, kind: urn ? 'WORKER' : 'USER', name: n, urn });
const ref = (id, handle, name, assignee) => ({ id, handle, name, assignee });
const unbroken = 'Unbroken' + 'W'.repeat(240); // no hyphen: a browser breaks after a hyphen, so only overflow-wrap keeps this inside
const long = 'Stack the blocked task and its blocker in the list, with-an-unbroken-token-that-is-far-wider-than-a-column-'.repeat(2);
const items = [{
  project: { handle: 'AT0.1', noProject: false, taskId: 'p1', title: 'A project' },
  children: [], lastActivityAt: '2026-12-26T10:00:00Z',
  blockers: { total: 4, truncated: false, entries: [
    { blocked: ref('t1', 'AT0.5', long, party('Ana')), blocker: ref('t2', 'AT0.9', 'Fix CI', party('Bo', 'hrn:worker:hadronmemory.com:hadron-dev-team:a-worker-with-a-rather-long-name')) },
    { blocked: ref('t1', 'AT0.5', long, party('Ana')), blocker: ref('t3', 'AT0.11', long, party('Cy')) },
    { blocked: ref('t4', 'AT0.12', null, null), blocker: ref('t5', 'AT0.13', 'Short', null) },
    { blocked: ref('t6', `AT0.${'H'.repeat(200)}`, unbroken, null), blocker: ref('t7', `AT0.${'K'.repeat(200)}`, unbroken, null) },
  ] },
}];
let browser;
try {
  await server.listen(); const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  const dir = process.env.BLOCKER_CAPTURE_DIR; if (dir) await mkdir(dir, { recursive: true });
  for (const width of [390, 1280]) for (const dark of [false, true]) {
    const page = await browser.newPage({ viewport: { width, height: 900 } });
    const errors = []; page.on('pageerror', (e) => errors.push(e.message));
    await page.route('**/__blocker_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Blockers fixture</title>' }));
    try {
      await page.goto(new URL('/__blocker_fixture', origin).href);
      await page.evaluate(({ css, dark }) => {
        document.head.innerHTML = `<style>${css}</style>`; document.documentElement.classList.toggle('dark', dark);
        document.body.className = 'bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100';
        document.body.innerHTML = '<main class="mx-auto min-w-0 max-w-7xl p-4" id="fixture"></main>';
      }, { css, dark });
      await page.evaluate(async (items) => {
        const { mountProjectTable } = await import('/src/lib/test/fixtures/blocker-entry-harness.ts');
        window.stop = mountProjectTable(document.getElementById('fixture'), items);
      }, items);
      await page.locator('[data-testid="metrics-blockers"] summary:visible').click();
      await page.locator('[data-testid="metrics-blocker-entry"]:visible').first().waitFor();
      assert.equal(await page.locator('[data-testid="metrics-blocker-entry"]:visible').count(), 4, 'one entry per pair');
      const geo = await page.evaluate(() => {
        const visible = (e) => e.getClientRects().length > 0;
        const cell = [...document.querySelectorAll('[data-testid="metrics-blockers"]')].find(visible).closest('td').getBoundingClientRect();
        return [...document.querySelectorAll('[data-testid="metrics-blocker-entry"]')].filter(visible).map((li) => {
          const r = li.getBoundingClientRect(); const a = li.querySelector('[data-testid="metrics-blocker-blocked"]'); const b = li.querySelector('[data-testid="metrics-blocker-blocker"]');
          return { vw: window.innerWidth, right: r.right, left: r.left, scrollW: li.scrollWidth, clientW: li.clientWidth, cellRight: cell.right, cellLeft: cell.left,
            aBottom: a.getBoundingClientRect().bottom, bTop: b.getBoundingClientRect().top,
            kids: [...li.querySelectorAll('a, span, div')].every((e) => { const q = e.getBoundingClientRect(); return q.right <= cell.right + 1; }) };
        });
      });
      for (const g of geo) {
        assert.ok(g.right <= g.cellRight + 1 && g.left >= g.cellLeft - 1, `${width}/${dark}: entry inside its column`);
        assert.ok(g.right <= g.vw && g.left >= 0, `${width}/${dark}: entry is inside the viewport, no sideways scroll to read it`);
        assert.ok(g.scrollW <= g.clientW + 1, `${width}/${dark}: entry has no sideways overflow`);
        assert.ok(g.bTop >= g.aBottom - 1, `${width}/${dark}: blocker stacked below blocked task`);
        assert.ok(g.kids, `${width}/${dark}: nothing inside the entry sticks out of the column`);
      }
      if (dir) await page.screenshot({ path: `${dir}/blockers-${width}-${dark ? 'dark' : 'light'}.png`, fullPage: true });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${width}/${dark}: page overflow`);
      assert.equal(errors.length, 0, errors.join('\n'));
      console.log(`${width}/${dark ? 'dark' : 'light'}: PASS 4 stacked entries inside the Blockers column`);
    } finally { await page.close(); }
  }
} finally { await browser?.close(); await server.close(); }
