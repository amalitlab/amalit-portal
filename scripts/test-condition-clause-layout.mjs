// portal#3432: at 390px a condition clause's remove button must not overlap its Value input, for a literal
// and a variable value, at the root and in a nested group. Real Chromium, compiled app CSS, the real
// ConditionBuilder from src/lib/test/fixtures/condition-clause-harness.ts. Synthetic data: no server.
//
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:condition-clause-layout  (CONDITION_SHOTS=<dir> saves screenshots)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';
import { watchViteReloads } from './lib/vite-reload-guard.mjs';

const stub = (name) => resolve('src/lib/test/stubs', name);
const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-condition-clause-layout',
  // portal#2818: `@sveltejs/kit` is imported only by the excluded superforms, which the entry scan does
  // not look inside: without `include` a cold cacheDir finds it mid-mount, re-optimises and reloads.
  optimizeDeps: {
    entries: ['src/lib/test/fixtures/condition-clause-harness.ts'],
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
// portal#2818: watched from before the first request, so no reload goes unseen.
const reloads = watchViteReloads(server);

const WIDTHS = [390, 1280];
// The builder sits in side panels narrower than the window (the Agent conversation panel), so at 390px
// the host is also narrowed step by step. `null` is the full column.
const HOSTS = { 390: [null, 340, 320, 300, 280, 260, 240], 1280: [null, 352] };

/** One record per clause row: the value input's box against the remove button's and the value column's. */
function measure() {
  const host = document.getElementById('host');
  const box = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width }; };
  const rows = [...host.querySelectorAll('button[aria-label="Remove clause"]')].map((remove) => {
    const row = remove.parentElement;
    const input = row.querySelector('input[aria-label="Literal value"], input[aria-label="Variable path"]');
    const kind = input.getAttribute('aria-label') === 'Literal value' ? 'literal' : 'variable';
    return { kind, row: box(row), remove: box(remove), input: box(input), column: box(input.parentElement.parentElement) };
  });
  return { rows, pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
}

if (process.env.CONDITION_SHOTS) mkdirSync(process.env.CONDITION_SHOTS, { recursive: true });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls?.local[0];
  assert.ok(origin, 'the Vite server reported no local URL (it did not bind 127.0.0.1)');
  const cssResponse = await fetch(new URL('src/app.css?direct', origin));
  assert.ok(cssResponse.ok, `app.css?direct fetch failed: ${cssResponse.status}`);
  const css = await cssResponse.text();
  assert.ok(css.length > 0, 'app.css?direct returned an empty stylesheet');
  browser = await chromium.launch({ headless: true });

  for (const scheme of ['light', 'dark']) {
    for (const [width, hostWidth] of WIDTHS.flatMap((w) => HOSTS[w].map((h) => [w, h]))) {
      const label = `${width}px ${scheme}, host ${hostWidth ?? 'full'}`;
      let page;
      let pageErrors = [];
      const reloadMark = reloads.mark();
      try {
        // portal#3591: a Vite re-optimisation can reload the page while it opens; `openFixture` drops that page and opens again.
        page = await reloads.openFixture(async () => {
          const opened = await browser.newPage({ viewport: { width, height: 900 } });
          pageErrors = [];
          try {
            opened.on('pageerror', (e) => { pageErrors.push(String(e)); });
            await opened.route('**/__condition_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Condition fixture</title>' }));
            const response = await opened.goto(new URL('/__condition_fixture', origin).href);
            assert.equal(response.status(), 200);
            await opened.evaluate(({ css, dark }) => {
              document.body.innerHTML = `<style>${css}</style><main id="host" style="margin: 0 16px;"></main>`;
              document.documentElement.classList.toggle('dark', dark);
              document.documentElement.style.background = document.body.style.background = dark ? '#09090b' : '#fafafa';
              document.body.style.color = dark ? '#fafafa' : '#18181b';
            }, { css, dark: scheme === 'dark' });
            await opened.evaluate(async () => {
              const { mountConditionClauses } = await import('/src/lib/test/fixtures/condition-clause-harness.ts');
              window.unmountPage = mountConditionClauses(document.getElementById('host'));
            });
            if (hostWidth) await opened.evaluate((w) => { document.getElementById('host').style.width = `${w}px`; }, hostWidth);
            await opened.waitForSelector('#host button[aria-label="Remove clause"]');
            await opened.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
          } catch (e) { await opened.close().catch(() => {}); throw e; }
          return opened;
        }, { label });

        const got = await page.evaluate(measure);
        assert.deepEqual(got.rows.map((r) => r.kind), ['literal', 'variable', 'literal', 'variable'], `${label}: precondition: the four clauses`);
        if (process.env.CONDITION_SHOTS) {
          await page.screenshot({ path: join(process.env.CONDITION_SHOTS, `condition-${width}-${hostWidth ?? 'full'}-${scheme}.png`), fullPage: true });
        }
        const failures = [];
        for (const [i, r] of got.rows.entries()) {
          const at = `${label}: clause ${i} (${r.kind})`;
          const overlaps = r.input.left < r.remove.right && r.remove.left < r.input.right && r.input.top < r.remove.bottom && r.remove.top < r.input.bottom;
          assert.ok(!overlaps, `${at}: the remove button (${r.remove.left}-${r.remove.right}) overlaps the value input (${r.input.left}-${r.input.right})`);
          assert.ok(r.input.right <= r.column.right + 0.5, `${at}: the value input runs ${r.input.right - r.column.right}px past its column`);
          assert.ok(r.remove.right <= r.row.right + 0.5, `${at}: the remove button lies outside its row`);
          assert.ok(r.input.width >= 60, `${at}: the value input is only ${r.input.width}px wide`);
          console.log(`ok ${at}: input ${Math.round(r.input.left)}-${Math.round(r.input.right)}, remove ${Math.round(r.remove.left)}-${Math.round(r.remove.right)}`);
        }
        assert.ok(got.pageOverflow <= 0, `${label}: the page scrolls sideways by ${got.pageOverflow}px`);
        await page.evaluate(() => window.unmountPage());
        assert.deepEqual(pageErrors, [], `${label}: the page raised uncaught errors`);
        const reloaded = reloads.explain(reloadMark, label);
        if (reloaded) throw reloaded;
      } catch (e) {
        if (pageErrors.length) console.error(`${label}: page errors before the failure:\n${pageErrors.join('\n')}`);
        throw reloads.explain(reloadMark, label, e);
      } finally {
        await page?.close().catch(() => {});
      }
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
