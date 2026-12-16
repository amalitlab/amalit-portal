// portal#3385: the rename dialog in real Chromium. jsdom cannot show these:
//  - a browser can close the modal <dialog> itself (a second Escape without user activation is not
//    cancelable); the page must notice (`onclose`), or Rename could not open the dialog again;
//  - after a refusal inside the dialog, focus lands on the name field once the modal is gone, with no
//    extra wait (the jsdom pin passed without `await tick()`; this is the proof it holds in a browser);
//  - Cancel hands focus back to the Rename button.
// `$app/forms` is app-forms-browser.ts: a real fetch round trip; the two POSTs are answered here.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:rename-worker-focus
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

const previewBody = JSON.stringify({ type: 'success', status: 200, data: { renamePreview: { key: 'w-1', name: 'Dora', counts: { sessions: 12, chatMessages: 340, workRecords: 7 } } } });
const refusalBody = JSON.stringify({ type: 'failure', status: 409, data: { rename: { key: 'w-1', refusal: { code: 'WORKER_NAME_TAKEN', outcomeUnknown: false, message: 'That name is already taken.' } } } });

async function mount(page) {
  await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><title>rename</title>' }));
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(new URL('/__blank', origin).href);
      await page.addStyleTag({ content: css });
      await page.evaluate(async () => {
        await import('/src/lib/test/fixtures/rename-worker-focus-harness.ts');
        window.__h = window.__mountRename();
      });
      return;
    } catch (e) {
      if (attempt >= 3 || !MOUNT_RETRYABLE.test(String(e))) throw e;
      console.log(`retry cold Vite mount ${attempt + 1}: ${String(e).split('\n')[0]}`);
    }
  }
}

async function run({ width, dark }) {
  const label = `${width}px ${dark ? 'dark' : 'light'}`;
  const context = await browser.newContext({ viewport: { width, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  let renameBody = refusalBody;
  await page.route(/renameWorkerPreview/, (r) => r.fulfill({ contentType: 'application/json', body: previewBody }));
  await page.route(/renameWorker(?!Preview)/, (r) => r.fulfill({ contentType: 'application/json', body: renameBody }));
  await mount(page);
  await page.evaluate((d) => document.documentElement.classList.toggle('dark', d), dark);

  const input = page.locator('#worker-rename-name');
  const rename = page.locator('form[action="?/renameWorkerPreview"] button[type=submit]');
  const dialog = page.locator('[data-testid="rename-dialog"]');
  const focused = () => page.evaluate(() => {
    const el = document.activeElement;
    return el && el !== document.body ? `${el.tagName}:${el.id || (el.textContent ?? '').trim().slice(0, 12)}` : 'BODY';
  });
  const openDialog = async () => {
    await input.fill('Dora');
    await rename.click();
    await dialog.waitFor({ state: 'visible', timeout: 5000 });
  };

  // 1. Escape is answered by the page (Cancel). Chromium may then close the modal on a second Escape WITHOUT
  //    a cancelable `cancel` (no user activation); Playwright's Escape is always cancelable, so that close is
  //    made the way the browser ends it: dialog.close(). The page must not keep a stale preview, so Rename
  //    opens the dialog again.
  await openDialog();
  assert.equal(await focused(), 'BUTTON:Cancel', `${label}: the dialog opens on its safe button`);
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached', timeout: 5000 });
  await openDialog();
  await dialog.evaluate((d) => d.close());
  await dialog.waitFor({ state: 'detached', timeout: 5000 });
  await openDialog();
  assert.equal(await dialog.count(), 1, `${label}: Rename opens the dialog again after the browser closed it`);

  // 2. Cancel: focus returns to the Rename button.
  await page.getByRole('button', { name: 'Cancel' }).click();
  await dialog.waitFor({ state: 'detached', timeout: 5000 });
  assert.equal(await focused(), 'BUTTON:Rename', `${label}: Cancel returns focus to Rename`);

  // 3. A refusal in the dialog: focus is on the name field the moment the modal is gone, no extra wait.
  await rename.click();
  await dialog.waitFor({ state: 'visible', timeout: 5000 });
  await dialog.getByRole('button', { name: 'Rename', exact: true }).click();
  await page.waitForFunction(() => !document.querySelector('[data-testid="rename-dialog"]') && document.activeElement?.id === 'worker-rename-name', undefined, { timeout: 5000 });
  assert.equal(await page.locator('[data-testid="rename-refusal-code"]').innerText(), 'WORKER_NAME_TAKEN', `${label}: the refusal is shown`);
  assert.equal(await input.getAttribute('aria-invalid'), 'true', `${label}: a name refusal marks the field invalid`);
  assert.equal(await input.inputValue(), 'Dora', `${label}: the typed name stays`);

  assert.deepEqual(errors, [], `${label}: no page errors`);
  console.log(`ok  ${label}: a browser-side close recovers, Cancel and refusal put focus back`);
  await context.close();
}

try {
  for (const width of [1280, 390]) for (const dark of [false, true]) await run({ width, dark });
} finally {
  await browser.close();
  await server.close();
}
