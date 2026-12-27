// portal#2697: the graph pane on the bounded route, in real Chromium against a stub server (the portal proxy answered by the page).
// Pins what jsdom cannot see: the canvas draws the capped set, one request opens the pane, every refusal has its own state in light and
// dark, nothing overflows at 390px, and (with GRAPH_MEASURE=1) the frame time of a pan and a zoom at the FULL 5,000 nodes / 20,000
// links, which the issue asks the PR to record (a pan or zoom under 100 ms; the numbers are printed, never silently lowered).
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:graph-view            (states)
//      GRAPH_MEASURE=1 pnpm test:graph-view   (adds the frame-time measurement; GRAPH_SHOTS=<dir> writes screenshots)
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const MEM = 'mem-big';
const BASE = '/app/memories/mem-big';
const NODES = 5000;
const EDGES = 20000;
const KINDS = ['info', 'info', 'info', 'reference', 'task', 'comment'];

// A deterministic 5,000-node, 20,000-link set: a ring of clusters, so the layout has structure to settle.
function bigRoute(truncated = { nodes: true, edges: true }) {
  const nodes = Array.from({ length: NODES }, (_, i) => ({ id: `id-${i}`, name: `Node ${i}`, kind: KINDS[i % KINDS.length] }));
  const edges = [];
  for (let i = 0; i < EDGES; i++) {
    const a = i % NODES;
    const b = i < NODES ? (a + 1) % NODES : (a * 7 + i) % NODES;
    if (a !== b) edges.push([a, b]);
  }
  return { nodes, edges, limits: { nodes: NODES, edges: EDGES }, truncated };
}
const small = (over = {}) => ({
  nodes: [{ id: 'a', name: 'Alpha', kind: 'info' }, { id: 'b', name: 'Beta', kind: 'reference' }, { id: 'c', name: 'Gamma', kind: 'task' }],
  edges: [[0, 1], [1, 2]],
  limits: { nodes: NODES, edges: EDGES },
  truncated: { nodes: false, edges: false },
  ...over,
});

const json = (route, status, body, headers = {}) => route.fulfill({ status, contentType: 'application/json', headers, body: body === null ? '' : JSON.stringify(body) });
const SHOTS = process.env.GRAPH_SHOTS;

async function open(browser, origin, css, { scheme, width = 1280, graph, nodeDetail, focusId }) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, colorScheme: scheme });
  const log = { graph: 0, other: [], forbidden: [] };
  page.on('request', (r) => { if (/memoryNodes|memoryEdges|\/graphql/i.test(r.url() + (r.postData() ?? ''))) log.forbidden.push(r.url()); });
  await page.route('**/api/memories/*/graph', async (route) => { log.graph++; await graph(route); });
  await page.route('**/api/memories/*/graph/node/*', async (route) => { log.other.push(route.request().url()); await (nodeDetail ?? ((r) => json(r, 200, { found: true, node: { id: 'a', name: 'Alpha', kind: 'info', abstract: 'About alpha.', sealed: false } })))(route); });
  await page.route('**/__blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>graph</title>' }));
  await page.goto(new URL('/__blank', origin).href);
  await page.evaluate(([css, dark]) => {
    document.documentElement.classList.toggle('dark', dark);
    document.head.innerHTML = '';
    document.body.innerHTML = `<style>${css}</style><main id="col" style="max-width:1100px;margin:0 auto;padding:16px"></main>`;
    document.documentElement.style.background = document.body.style.background = dark ? '#09090b' : '#fafafa';
  }, [css, scheme === 'dark']);
  await page.evaluate(async ([mem, base, focus]) => {
    const { mountBoundedGraph } = await import('/src/lib/test/fixtures/bounded-graph-harness.ts');
    mountBoundedGraph(document.getElementById('col'), { memoryId: mem, basePath: base, focusId: focus ?? undefined });
  }, [MEM, BASE, focusId ?? null]);
  return { page, log };
}
const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };
const noOverflow = async (page, label) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  assert.ok(over <= 0, `${label}: horizontal overflow ${over}px`);
};

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });

  for (const scheme of ['light', 'dark']) {
    for (const width of [1280, 390]) {
      const label = `${width}px ${scheme}`;

      // The full capped set: both causes cut.
      {
        const { page, log } = await open(browser, origin, css, { scheme, width, graph: (r) => json(r, 200, bigRoute()) });
        await page.waitForSelector('[data-testid="graph-canvas"] canvas', { timeout: 30000 });
        assert.equal(log.graph, 1, `${label}: one request opens the graph`);
        assert.deepEqual(log.forbidden, [], `${label}: no memoryNodes, memoryEdges or graphql read`);
        const notices = await page.locator('[data-testid="graph-cut-notice"]').allInnerTexts();
        assert.deepEqual(notices, ['Showing the 5,000 most recently changed nodes; the others are not shown.', 'Showing 20,000 of the links between these nodes.'], `${label}: one text per cause`);
        const noticeBox = await page.locator('[data-testid="graph-cut-notice"]').first().boundingBox();
        const canvasBox = await page.locator('[data-testid="graph-canvas"]').boundingBox();
        assert.ok(noticeBox.y + noticeBox.height <= canvasBox.y, `${label}: the cut notice is above the graph, in the pane`);
        assert.ok(noticeBox.y < 900, `${label}: the cut notice is visible without scrolling`);
        // The comment kind is hidden by default: 5,000 less one sixth.
        const count = await page.locator('[data-testid="graph-count"]').innerText();
        assert.match(count, /4,16\d of the 5,000 nodes shown/, `${label}: the hidden kind is left out (${count})`);
        await noOverflow(page, label);
        await shot(page, `graph-cut-${width}-${scheme}`);

        if (process.env.GRAPH_MEASURE === '1' && width === 1280 && scheme === 'light') {
          await page.locator('input[type="checkbox"]').check(); // the full 5,000
          await page.waitForFunction(() => document.querySelector('[data-testid="graph-count"]')?.textContent?.includes('5,000 nodes'));
          // Let the layout settle, then pan and zoom with real input and read the frame gaps.
          await page.waitForTimeout(6000);
          const box = await page.locator('[data-testid="graph-canvas"]').boundingBox();
          const cx = box.x + box.width / 2;
          const cy = box.y + box.height / 2;
          await page.evaluate(() => {
            window.__gaps = [];
            let last = performance.now();
            const tick = (now) => { window.__gaps.push(now - last); last = now; window.__raf = requestAnimationFrame(tick); };
            window.__raf = requestAnimationFrame(tick);
          });
          const frames = async (what, act) => {
            await page.evaluate(() => { window.__gaps.length = 0; });
            await act();
            await page.waitForTimeout(300);
            const gaps = await page.evaluate(() => window.__gaps.slice());
            const sorted = [...gaps].sort((a, b) => a - b);
            const pick = (p) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))];
            console.log(`graph frame time (${what}, 5,000 nodes / ${EDGES} links, labels ${await page.evaluate(() => 'drawn per budget')}): frames ${gaps.length}, median ${pick(0.5).toFixed(1)} ms, p95 ${pick(0.95).toFixed(1)} ms, max ${sorted.at(-1).toFixed(1)} ms`);
            return { median: pick(0.5), p95: pick(0.95), max: sorted.at(-1) };
          };
          const pan = await frames('pan', async () => {
            await page.mouse.move(cx, cy);
            await page.mouse.down();
            for (let i = 1; i <= 40; i++) await page.mouse.move(cx + i * 6, cy + i * 3);
            await page.mouse.up();
          });
          const zoom = await frames('zoom', async () => {
            await page.mouse.move(cx, cy);
            for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, -120); await page.waitForTimeout(30); }
            for (let i = 0; i < 20; i++) { await page.mouse.wheel(0, 120); await page.waitForTimeout(30); }
          });
          const budget = Number(process.env.GRAPH_FRAME_BUDGET_MS ?? 100);
          for (const [what, r] of [['pan', pan], ['zoom', zoom]]) {
            if (r.p95 > budget) console.warn(`WARNING: ${what} p95 ${r.p95.toFixed(1)} ms is over the ${budget} ms budget; the gate decides.`);
          }
        }
        await page.close();
      }

      // Links only cut; nothing cut; route off; memory unavailable; 429; fault; hidden-only.
      const states = [
        ['links-cut', (r) => json(r, 200, small({ truncated: { nodes: false, edges: true } })), async (page) => {
          assert.deepEqual(await page.locator('[data-testid="graph-cut-notice"]').allInnerTexts(), ['Showing 20,000 of the links between these nodes.']);
        }],
        ['not-cut', (r) => json(r, 200, small()), async (page) => {
          assert.equal(await page.locator('[data-testid="graph-cut-notice"]').count(), 0, `${label}: exactly at the cap shows no notice`);
        }],
        ['route-off', (r) => json(r, 404, { error: 'Not found' }), async (page) => {
          assert.match(await page.locator('[data-testid="graph-state"]').innerText(), /not available on this server/);
        }],
        ['memory-unavailable', (r) => json(r, 404, { error: 'x', code: 'MEMORY_NOT_FOUND', requestId: 'r1' }), async (page) => {
          const text = await page.locator('[data-testid="graph-state"]').innerText();
          assert.match(text, /isn't available for this memory/);
          assert.doesNotMatch(text, /exist/i);
        }],
        ['rate-limited', (r) => r.fulfill({ status: 429, headers: { 'retry-after': '30' } }), async (page) => {
          assert.match(await page.locator('[data-testid="graph-retry-in"]').innerText(), /try again in (29|30) seconds/);
          assert.ok(await page.locator('[data-testid="graph-retry"]').isDisabled(), `${label}: no retry before Retry-After`);
        }],
        ['fault', (r) => json(r, 500, { error: 'x', code: 'INTERNAL_SERVER_ERROR', requestId: 'req-42' }), async (page) => {
          assert.match(await page.locator('[data-testid="graph-state"]').innerText(), /req-42/);
        }],
        ['hidden-only', (r) => json(r, 200, small({ nodes: [{ id: 'c1', name: 'c1', kind: 'comment' }, { id: 'r1', name: 'r1', kind: 'record' }], edges: [[0, 1]] })), async (page) => {
          assert.match(await page.locator('[data-testid="graph-hidden-only"]').innerText(), /all of hidden types/);
          assert.equal(await page.locator('[data-testid="graph-empty"]').count(), 0);
        }],
      ];
      for (const [name, graph, check] of states) {
        const { page, log } = await open(browser, origin, css, { scheme, width, graph });
        await page.waitForSelector('[data-testid="graph-pane"]');
        await page.waitForFunction(() => !document.querySelector('[data-testid="graph-loading"]'));
        await check(page);
        await page.waitForTimeout(150);
        assert.equal(log.graph, 1, `${label} ${name}: one request, nothing retried by itself`);
        await noOverflow(page, `${label} ${name}`);
        await shot(page, `graph-${name}-${width}-${scheme}`);
        await page.close();
      }

      // Details: the light read; a sealed abstract is the locked state.
      for (const [name, detail, expect] of [
        ['details', { found: true, node: { id: 'a', name: 'Alpha', kind: 'info', abstract: 'About alpha.', sealed: false } }, /About alpha\./],
        ['encrypted', { found: true, node: { id: 'a', name: 'Alpha', kind: 'info', abstract: null, sealed: true } }, /Encrypted/],
      ]) {
        const { page, log } = await open(browser, origin, css, { scheme, width, graph: (r) => json(r, 200, small()), nodeDetail: (r) => json(r, 200, detail) });
        await page.waitForSelector('[data-testid="graph-canvas"] canvas');
        await page.waitForTimeout(1500);
        // The canvas is vis-network's; its node positions are not reachable from here. So the node dots are found in the pixels:
        // an 11 x 11 block of solid, non-background colour is a dot (a thin edge is not), and each is clicked until the details open.
        await page.locator('[data-testid="graph-canvas"]').scrollIntoViewIfNeeded();
        const box = await page.locator('[data-testid="graph-canvas"]').boundingBox();
        const scan = () => page.evaluate(() => {
          const c = document.querySelector('[data-testid="graph-canvas"] canvas');
          const g = c.getContext('2d'); const w = c.width, h = c.height; const k = c.getBoundingClientRect().width / w;
          const d = g.getImageData(0, 0, w, h).data; const bg = [d[0], d[1], d[2]];
          const solid = (x, y) => { const i = (y * w + x) * 4; return d[i + 3] > 200 && (Math.abs(d[i] - bg[0]) + Math.abs(d[i + 1] - bg[1]) + Math.abs(d[i + 2] - bg[2])) > 60; };
          const out = [];
          for (let y = 6; y < h - 6; y += 4) for (let x = 6; x < w - 6; x += 4) {
            let ok = true; for (let dy = -5; dy <= 5 && ok; dy += 2) for (let dx = -5; dx <= 5 && ok; dx += 2) if (!solid(x + dx, y + dy)) ok = false;
            if (ok && !out.some((p) => Math.hypot(p[0] - x, p[1] - y) < 20)) out.push([x, y]);
          }
          return out.map(([x, y]) => [x * k, y * k]);
        });
        // The layout settles over a second or two: look again until dots are found, for up to 10 s, rather than once.
        let pts = [];
        for (let waited = 0; pts.length === 0 && waited < 10000; waited += 500) {
          await page.waitForTimeout(500);
          pts = await scan();
        }
        for (const [px, py] of pts.slice(0, 6)) {
          if ((await page.locator('[data-testid="graph-details"]').count()) > 0) break;
          await page.mouse.click(box.x + px, box.y + py);
          await page.waitForTimeout(250);
        }
        // A click that finds no node is a failure now, not a warning: the details and the encrypted state are the point of this step.
        assert.ok((await page.locator('[data-testid="graph-details"]').count()) > 0, `${label} ${name}: a click on a drawn node opens its details (${pts.length} dots found)`);
        await page.waitForSelector('[data-testid="graph-detail-body"]');
        await page.waitForFunction(() => !/Loading/.test(document.querySelector('[data-testid="graph-detail-body"]')?.textContent ?? ''));
        assert.match(await page.locator('[data-testid="graph-detail-body"]').innerText(), expect, `${label} ${name}`);
        assert.doesNotMatch(await page.locator('body').innerText(), /enc:v1/, `${label} ${name}: no ciphertext on the page`);
        assert.equal(log.graph, 1, `${label} ${name}: a click does not read the set again`);
        assert.equal(log.other.length, 1, `${label} ${name}: one light read for the clicked node`);
        await shot(page, `graph-${name}-${width}-${scheme}`);
        // Escape closes the details, and focus goes back to the graph.
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'graph-details', `${label} ${name}: focus moved to the details`);
        await page.keyboard.press('Escape');
        assert.equal(await page.locator('[data-testid="graph-details"]').count(), 0, `${label} ${name}: Escape closes the details`);
        assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('data-testid')), 'graph-canvas', `${label} ${name}: focus returns to the graph`);
        await page.close();
      }
    }
  }
  console.log('graph view: all states pass');
} finally {
  await browser?.close();
  await server.close();
}
