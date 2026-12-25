// portal#3308: the cast dialog shows the final worker name and the case warning before the cast.
// Real Chromium on the real App page (same harness as test-cast-submit-focus.mjs); the preview endpoint and the
// cast POST are faked at the network layer. Legs: `steve` shows the name and the warning, `Steve` shows the
// name and no warning, the preview carries the cast's agent and team choice, a failed preview shows nothing
// and the cast still goes out with the name as typed, light and dark, desktop and phone width.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:cast-preview
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const STUBS = {
  '$app/stores': '/src/lib/test/stubs/app-stores.ts',
  '$app/navigation': '/src/lib/test/stubs/app-navigation.ts',
  '$app/state': '/src/lib/test/stubs/app-state.ts',
  '$app/forms': '/src/lib/test/stubs/app-forms-browser.ts',
  '$app/environment': '/src/lib/test/stubs/app-environment.ts',
  '$env/dynamic/public': '/src/lib/test/stubs/env-dynamic-public.ts',
};
const MOUNT_RETRYABLE = /Execution context was destroyed|effect_orphan/i;

const server = await createServer({
  server: { host: '127.0.0.1', port: 0 },
  // superforms (a dependency) imports `$app/forms` itself; the transform below only reaches app code.
  optimizeDeps: { exclude: ['sveltekit-superforms'] },
  resolve: { alias: [{ find: /^\$app\/forms$/, replacement: fileURLToPath(new URL('../src/lib/test/stubs/app-forms-browser.ts', import.meta.url)) }] },
  plugins: [{
    name: 'stub-app-modules',
    enforce: 'pre',
    transform(code) {
      if (!code.includes("from '$app/") && !code.includes("from '$env/")) return null;
      let out = code;
      for (const [mod, stub] of Object.entries(STUBS)) out = out.replaceAll(`from '${mod}'`, `from '${stub}'`);
      return out;
    },
  }],
});
await server.listen();
const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
const browser = await chromium.launch({ headless: true });

// The answer superforms reads (plain JSON through app-forms-browser.ts): { form: { id, valid, posted, errors, data, message } }.
const successBody = (id) => JSON.stringify({
  type: 'success', status: 200,
  data: { form: { id, valid: true, posted: true, errors: {}, data: {}, message: { type: 'success', text: 'Worker cast.' } } },
});

async function mount(page) {
  await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>cast</title>' }));
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(new URL('/__blank', origin).href);
      await page.addStyleTag({ content: css });
      await page.evaluate(async () => {
        await import('/src/lib/test/fixtures/cast-submit-focus-harness.ts');
        window.__h = await window.__mountCastPage();
      });
      return;
    } catch (e) {
      if (attempt >= 3 || !MOUNT_RETRYABLE.test(String(e))) throw e;
      console.log(`retry cold Vite mount ${attempt + 1}: ${String(e).split('\n')[0]}`);
    }
  }
}

async function waitUntil(condition, message, timeout = 5000) {
  const start = Date.now();
  while (!condition()) {
    if (Date.now() - start > timeout) assert.fail(message);
    await new Promise((r) => setTimeout(r, 25));
  }
}

// The `name` field of the posted form, whether it went out urlencoded or as multipart form data.
function postedName(body) {
  if (!body) return null;
  const multipart = /name="name"\r?\n\r?\n([^\r\n]*)/.exec(body);
  return multipart ? multipart[1] : new URLSearchParams(body).get('name');
}

async function run({ width, dark }) {
  const label = `${width}px ${dark ? 'dark' : 'light'}`;
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));

  await page.route('**/roster', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ kind: 'hidden' }) }));
  const WARNING = 'All lower case. It is stored exactly as typed.';
  const asked = [];
  let answered = 0;
  let previewMode = 'server';
  await page.route(/cast-preview/, (route) => {
    const q = new URL(route.request().url()).searchParams;
    asked.push(Object.fromEntries(q));
    if (previewMode === 'fail') {
      return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ kind: 'failed' }) }).then(() => { answered++; });
    }
    const name = q.get('name').trim();
    const flat = name.toLowerCase() === name || name.toUpperCase() === name;
    return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ kind: 'ok', name, nameWarning: flat ? WARNING : null }) }).then(() => { answered++; });
  });
  let posted = null;
  await page.route(/castWorker/, async (route) => {
    posted = route.request().postData();
    const id = await page.evaluate(() => document.querySelector('input[name="__superform_id"]').value);
    await route.fulfill({ contentType: 'application/json', body: successBody(id) });
  });

  await mount(page);
  await page.evaluate((d) => document.documentElement.classList.toggle('dark', d), dark);
  await page.getByRole('button', { name: 'Cast a worker' }).click();
  await page.selectOption('select[name="agentId"]', 'agent-a');
  const preview = page.locator('[data-testid="cast-name-preview"]');
  const shows = (re) => page.waitForFunction(
    ([sel, source]) => new RegExp(source).test(document.querySelector(sel)?.textContent ?? ''),
    ['[data-testid="cast-name-preview"]', re.source], { timeout: 5000 },
  );

  // The help text under the Name field, found by its id, measured before anything is typed. A sub-pixel difference is
  // layout rounding, not movement: the tolerance is a quarter of a pixel (portal#3640).
  const helpTop = () => page.evaluate(() => document.getElementById('castNameHelp').getBoundingClientRect().top);
  const HELP_TOLERANCE_PX = 0.25;
  const idleTop = await helpTop();
  // Nothing typed: nothing asked, nothing shown.
  assert.equal((await preview.innerText()).trim(), '', `${label}: no preview before a name is typed`);
  assert.equal(asked.length, 0, `${label}: nothing is asked before a name is typed`);

  for (const typed of ['steve', 'STEVE']) {
    await page.fill('input[name="name"]', typed);
    await shows(new RegExp(`This worker will be called ${typed}`));
    assert.ok((await preview.innerText()).includes(WARNING), `${label}: ${typed} shows the warning`);
  }
  if (process.env.CAST_PREVIEW_SHOTS) await page.locator('form[action="?/castWorker"]').screenshot({ path: `${process.env.CAST_PREVIEW_SHOTS}/cast-preview-warning-${width}-${dark ? 'dark' : 'light'}.png` });
  // The Name input is described by the preview region, which exists in the rendered page (portal#3632).
  const described = await page.evaluate(() => {
    const ids = (document.querySelector('input[name="name"]').getAttribute('aria-describedby') ?? '').split(/\s+/);
    return { ids, exists: ids.map((id) => !!document.getElementById(id)) };
  });
  assert.ok(described.ids.includes('castNamePreview'), `${label}: the Name input names the preview region`);
  assert.ok(described.exists.every(Boolean), `${label}: every id the Name input names exists`);
  // The help text under the field must not move when a preview without a warning appears.
  for (const typed of ['Steve', 'McKay', 'de Vries']) {
    await page.fill('input[name="name"]', typed);
    await shows(new RegExp(`This worker will be called ${typed}`));
    assert.ok(Math.abs((await helpTop()) - idleTop) <= HELP_TOLERANCE_PX, `${label}: ${typed} shows its preview without moving the help text`);
    assert.ok(!(await preview.innerText()).includes(WARNING), `${label}: ${typed} shows no warning`);
  }
  const last = asked.at(-1);
  assert.deepEqual(last, { agentId: 'agent-a', name: 'de Vries', reporting: 'none', reportsTo: '' }, `${label}: the preview carries the cast's agent, name and No team choice`);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `${label}: no horizontal scroll`);

  // A failed preview shows nothing and the cast still goes out, name as typed.
  previewMode = 'fail';
  const before = asked.length;
  await page.fill('input[name="name"]', 'steve');
  await waitUntil(() => asked.length > before && answered >= asked.length, `${label}: the failed preview was asked and answered`);
  // The answer was delivered; once frames have painted after it the region must still be empty.
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  assert.equal((await preview.innerText()).trim(), '', `${label}: a failed preview shows nothing, not a warning`);
  await page.getByRole('button', { name: 'Cast', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('form[action="?/castWorker"]'), undefined, { timeout: 5000 });
  assert.equal(postedName(posted), 'steve', `${label}: the cast went out with the name field as typed`);
  assert.deepEqual(errors, [], `${label}: no page errors`);
  console.log(`ok  ${label}: name and warning shown, no warning for mixed case, failed preview shows nothing and does not block the cast`);
  await context.close();
}

try {
  for (const width of [1280, 390]) for (const dark of [false, true]) await run({ width, dark });
} finally {
  await browser.close();
  await server.close();
}
