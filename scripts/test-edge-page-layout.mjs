// portal#3441: the node edge page does not scroll sideways at 390px with a nested condition group.
// portal#3462: nor with a variable name that has no break point (the "Fires when …" sentence).
// Real Chromium, the compiled app CSS, and the REAL page inside the /app shell's row, from
// src/lib/test/fixtures/edge-page-layout-harness.ts.
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:edge-page-layout  (EDGE_SHOTS=<dir> saves screenshots)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';

const stub = (name) => resolve('src/lib/test/stubs', name);
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-edge-page-layout',
  optimizeDeps: {
    entries: ['src/lib/test/fixtures/edge-page-layout-harness.ts'],
    exclude: ['sveltekit-superforms'],
    include: ['@sveltejs/kit'],
  },
  server: { host: '127.0.0.1', port: 0 },
  resolve: { alias: {
    $lib: resolve('src/lib'),
    '$app/navigation': stub('app-navigation.ts'),
    '$app/environment': stub('app-environment.ts'),
    '$app/stores': stub('app-stores.ts'),
    '$app/state': stub('app-state.ts'),
    '$app/forms': stub('app-forms.ts'),
    '$env/dynamic/public': stub('env-dynamic-public.ts'),
  } },
  plugins: [tailwindcss(), svelte()],
});

if (process.env.EDGE_SHOTS) mkdirSync(process.env.EDGE_SHOTS, { recursive: true });
let browser;
const failures = [];
try {
  await server.listen();
  const origin = server.resolvedUrls?.local[0];
  assert.ok(origin, 'the Vite server reported no local URL');
  const cssResponse = await fetch(new URL('src/app.css?direct', origin));
  assert.ok(cssResponse.ok, `app.css?direct fetch failed: ${cssResponse.status}`);
  const css = await cssResponse.text();
  assert.ok(css.length > 1000, `compiled app.css looks empty (${css.length} bytes)`);
  // portal#3463: a Tailwind scan miss would drop the class the page's fieldset relies on and fail only
  // as a layout symptom; name it here so the cause is loud.
  assert.match(css, /\.min-w-0\b/, 'the compiled app CSS has no .min-w-0 rule (a Tailwind scan miss)');
  browser = await chromium.launch({ headless: true });

  for (const width of [390, 1280]) {
    for (const scheme of ['light', 'dark']) {
      for (const shape of ['flat', 'nested', 'twice nested', 'three deep', 'long name', 'read-only']) {
        const readOnly = shape === 'read-only';
        const label = `${width}px ${scheme}, ${shape}`;
        const page = await browser.newPage({ viewport: { width, height: 844 } });
        const pageErrors = [];
        page.on('pageerror', (e) => pageErrors.push(String(e)));
        await page.route('**/__edge_page_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Edge page fixture</title>' }));
        await page.goto(new URL('/__edge_page_fixture', origin).href);
        await page.evaluate(({ css, dark }) => {
          document.head.innerHTML = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>`;
          document.documentElement.classList.toggle('dark', dark);
          document.body.className = 'bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100';
          // The /app shell's row: same classes as src/routes/app/+layout.svelte.
          document.body.innerHTML = '<main><div class="flex gap-4 px-4 py-8 sm:gap-8 sm:px-6">'
            + '<aside class="w-48 shrink-0 hidden sm:flex">Sidebar</aside>'
            + '<div class="min-w-0 flex-1" id="fixture"></div></div></main>';
        }, { css, dark: scheme === 'dark' });
        await page.evaluate(async (shape) => {
          const { mountEdgePage } = await import('/src/lib/test/fixtures/edge-page-layout-harness.ts');
          await mountEdgePage(document.getElementById('fixture'), shape === 'read-only' ? 'nested' : shape, shape !== 'read-only');
          await document.fonts.ready;
        }, shape);
        await page.locator('button[aria-label="Remove clause"]').first().waitFor();
        const got = await page.evaluate(() => ({
          clauses: document.querySelectorAll('button[aria-label="Remove clause"]').length,
          scrollWidth: document.documentElement.scrollWidth,
          formRight: Math.round(document.querySelector('form').getBoundingClientRect().right),
          fieldsetDisabled: document.querySelector('fieldset:has(> form)')?.disabled,
        }));
        if (process.env.EDGE_SHOTS) await page.screenshot({ fullPage: true, path: join(process.env.EDGE_SHOTS, `edge-${width}-${scheme}-${shape.replace(' ', '-')}.png`) });
        assert.ok(got.clauses >= 2, `${label}: precondition: the builder shows the clauses`);
        console.log(`${label}: scrollWidth ${got.scrollWidth}, form right ${got.formRight}`);
        if (got.scrollWidth !== width) failures.push(`${label}: the page scrolls sideways (${got.scrollWidth} > ${width})`);
        // portal#3463: the form stays inside the viewport, not only the document's scroll width.
        if (got.formRight > width) failures.push(`${label}: the form overflows the viewport (right edge ${got.formRight} > ${width})`);
        // The read-only mount (canWriteMemory false) disables the whole fieldset and still fits.
        assert.equal(got.fieldsetDisabled, readOnly, `${label}: the form's fieldset is ${readOnly ? 'disabled' : 'enabled'} when ${readOnly ? 'the memory is read-only' : 'the memory is writable'}`);
        assert.deepEqual(pageErrors, [], `${label}: the page raised uncaught errors`);
        await page.close();
      }
    }
  }
  assert.deepEqual(failures, []);
} finally {
  await browser?.close();
  await server.close();
}
