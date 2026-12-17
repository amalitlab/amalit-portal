// portal#3425: a long organization name with no break point wraps in the members page header
// instead of widening the page. Real Chromium, the compiled app CSS, and the REAL page inside the
// /app shell's row, from src/lib/test/fixtures/members-org-name-layout-harness.ts.
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:members-org-name-layout  (MEMBERS_ORG_SHOTS=<dir> saves screenshots)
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
  cacheDir: 'node_modules/.vite-members-org-name-layout',
  optimizeDeps: {
    entries: ['src/lib/test/fixtures/members-org-name-layout-harness.ts'],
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

if (process.env.MEMBERS_ORG_SHOTS) mkdirSync(process.env.MEMBERS_ORG_SHOTS, { recursive: true });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls?.local[0];
  assert.ok(origin, 'the Vite server reported no local URL');
  const cssResponse = await fetch(new URL('src/app.css?direct', origin));
  assert.ok(cssResponse.ok, `app.css?direct fetch failed: ${cssResponse.status}`);
  const css = await cssResponse.text();
  assert.ok(css.length > 1000, `compiled app.css looks empty (${css.length} bytes)`);
  browser = await chromium.launch({ headless: true });

  for (const width of [390, 1280]) {
    for (const scheme of ['light', 'dark']) {
      const label = `${width}px ${scheme}`;
      const page = await browser.newPage({ viewport: { width, height: 844 } });
      const pageErrors = [];
      page.on('pageerror', (e) => pageErrors.push(String(e)));
      await page.route('**/__members_org_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Members page fixture</title>' }));
      await page.goto(new URL('/__members_org_fixture', origin).href);
      await page.evaluate(({ css, dark }) => {
        document.head.innerHTML = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>`;
        document.documentElement.classList.toggle('dark', dark);
        document.body.className = 'bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100';
        // The /app shell's row: same classes as src/routes/app/+layout.svelte.
        document.body.innerHTML = '<main><div class="flex gap-4 px-4 py-8 sm:gap-8 sm:px-6">'
          + '<aside class="w-48 shrink-0 hidden sm:flex">Sidebar</aside>'
          + '<div class="min-w-0 flex-1" id="fixture"></div></div></main>';
      }, { css, dark: scheme === 'dark' });
      await page.evaluate(async () => {
        const { mountMembersPage } = await import('/src/lib/test/fixtures/members-org-name-layout-harness.ts');
        await mountMembersPage(document.getElementById('fixture'));
        await document.fonts.ready;
      });
      const name = page.locator('[data-testid="platform-admin-org"] > p');
      await name.waitFor();
      const got = await name.evaluate((p) => ({
        text: p.textContent,
        right: p.getBoundingClientRect().right,
        clips: p.scrollWidth > p.clientWidth + 1,
        lines: Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)),
        scrollWidth: document.documentElement.scrollWidth,
      }));
      if (process.env.MEMBERS_ORG_SHOTS) await page.screenshot({ path: join(process.env.MEMBERS_ORG_SHOTS, `members-org-name-${width}-${scheme}.png`) });
      assert.equal(got.text, 'Acme' + 'Q'.repeat(60), `${label}: the full name must stay in the header`);
      assert.ok(got.scrollWidth <= width, `${label}: the page scrolls sideways (${got.scrollWidth} > ${width})`);
      assert.ok(got.right <= width && !got.clips, `${label}: the name runs out of its box`);
      if (width === 390) assert.ok(got.lines >= 2, `${label}: a 64-character name must wrap at phone width (${got.lines} line)`);
      assert.deepEqual(pageErrors, [], `${label}: the page raised uncaught errors`);
      console.log(`ok ${label}: ${got.lines} line(s), scrollWidth ${got.scrollWidth}`);
      await page.close();
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
