// #3823: on the conversations page a drop on a stage's target handle connects even when a rule's label is drawn over that handle, and
// clicking a rule's label still selects that rule when no connection is being dragged. Real Chromium: jsdom has no hit testing, and the
// defect is which element sits under the pointer (`elementFromPoint`), so only a browser can pin it.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:conversation-connect
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });

  for (const dark of [false, true]) {
    const mode = dark ? 'dark' : 'light';
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    // Inert HTML, as in the other layout scripts: /@vite/client can fall through to Kit's 404 document, whose late hydration resets the DOM.
    await page.route('**/__conversation_canvas_fixture', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Conversation canvas fixture</title>' }),
    );
    const res = await page.goto(new URL('/__conversation_canvas_fixture', origin).href);
    assert.equal(res?.status(), 200, 'fixture document must not boot a Kit error page');
    await page.evaluate((css) => {
      document.head.innerHTML = '';
      document.body.innerHTML = `<style>${css}</style><main id="c" style="width:1100px"></main>`;
    }, css);
    await page.evaluate(async () => {
      const { mountCanvas } = await import('/src/lib/test/fixtures/conversation-canvas-harness.ts');
      window.harness = await mountCanvas(document.getElementById('c'));
    });
    await page.evaluate((dark) => document.documentElement.classList.toggle('dark', dark), dark);
    await page.waitForSelector('.svelte-flow__edge-label');
    await page.waitForTimeout(600); // fitView settles

    const centre = (selector) => page.evaluate((selector) => {
      const b = document.querySelector(selector).getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, selector);
    const handle = (id, kind) => centre(`.svelte-flow__node[data-id="${id}"] .svelte-flow__handle.${kind}`);
    const under = (p) => page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y);
      return { handle: !!el?.closest('.svelte-flow__handle'), label: !!el?.closest('.svelte-flow__edge-label'), node: el?.closest('.svelte-flow__node')?.dataset.id ?? null };
    }, p);
    const state = () => page.evaluate(() => ({ connects: window.harness.connects.slice(), selects: window.harness.selects.slice() }));
    const reset = () => page.evaluate(() => { window.harness.connects.length = 0; window.harness.selects.length = 0; });

    // The scene is the defect's scene: at rest a label, not the handle, is what the pointer would hit on these two target handles.
    const askIn = await handle('ask', 'target');
    const byeIn = await handle('bye', 'target');
    assert.equal((await under(askIn)).label, true, `${mode}: the scene must put a label over ask's target handle`);
    assert.equal((await under(byeIn)).label, true, `${mode}: the scene must put a label over bye's target handle`);

    const drag = async (from, to) => {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 6 });
      await page.mouse.move(to.x, to.y, { steps: 6 });
      const hit = await under(to);
      await page.mouse.up();
      return hit;
    };

    // Condition 1: a drop on a handle under a label connects (from bye, and from greet).
    await reset();
    const hitAsk = await drag(await handle('end', 'source'), askIn);
    assert.equal(hitAsk.handle, true, `${mode}: during a connection drag ask's target handle takes the pointer, not the label over it`);
    assert.deepEqual((await state()).connects, [['end', 'ask']], `${mode}: a drop from end on ask's target handle connects`);
    await reset();
    const hitBye = await drag(await handle('end', 'source'), byeIn);
    assert.equal(hitBye.handle, true, `${mode}: during a connection drag bye's target handle takes the pointer`);
    assert.deepEqual((await state()).connects, [['end', 'bye']], `${mode}: a drop from end on bye's target handle connects`);

    // Condition 2: with no connection being dragged a label is a click target again, and selects its rule (the canvas marks that edge
    // selected, as it did before this change; that click does not report to the page, only a click on the edge line does).
    assert.equal((await under(askIn)).label, true, `${mode}: after the drag the label takes the pointer back`);
    await reset();
    const label = await centre('.svelte-flow__edge-label');
    await page.mouse.click(label.x, label.y);
    const selectedEdges = () => page.evaluate(() => [...document.querySelectorAll('.svelte-flow__edge.selected')].map((e) => e.getAttribute('data-id')));
    assert.deepEqual(await selectedEdges(), ['r-greet-ask'], `${mode}: clicking the "next" label selects its rule`);

    // A drag that ends on the pane, not a handle, must not leave the labels dead either.
    await reset();
    await page.mouse.move(askIn.x + 60, askIn.y - 60);
    const out = await handle('end', 'source');
    await page.mouse.move(out.x, out.y);
    await page.mouse.down();
    await page.mouse.move(out.x + 5, out.y + 200, { steps: 6 });
    await page.mouse.up();
    assert.equal((await under(askIn)).label, true, `${mode}: a drag released on the pane gives the labels back their pointer`);
    assert.deepEqual(errors, [], `${mode}: page errors`);
    await page.close();
  }
  console.log('test-conversation-connect: ok');
} finally {
  await browser?.close();
  await server.close();
}
