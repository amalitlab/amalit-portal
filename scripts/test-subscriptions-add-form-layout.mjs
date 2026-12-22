// portal#3311: the Subscriptions page's Add form, with an organization chosen, at 390px and 1280px.
// At 390px the chip under the organization's name reads its URN (it was an empty box between two
// icons: the form's first column was ~90px wide, so the URN text collapsed to nothing), both copy
// buttons sit with it inside the form, and the page does not scroll sideways. At 1280px the form
// stays one row (organization, Role, Add) and the chip reads the same URN. Real Chromium, the
// compiled app CSS, and the REAL page from src/lib/test/fixtures/subscriptions-add-form-harness.ts.
// Synthetic data: no server.
//
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:subscriptions-add-form-layout  (SUBSCRIPTIONS_SHOTS=<dir> saves screenshots)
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
  cacheDir: 'node_modules/.vite-subscriptions-add-form-layout',
  // portal#2818: `@sveltejs/kit` is imported only by the excluded superforms, which the entry scan does
  // not look inside: without `include` a cold cacheDir finds it mid-mount, re-optimises and reloads.
  optimizeDeps: {
    entries: ['src/lib/test/fixtures/subscriptions-add-form-harness.ts'],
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
const ORG_URN = 'hrn:org:sample.org';

/** Measured inside the page: every box the checks need. */
function measure(urn) {
  const host = document.getElementById('host');
  const box = (el) => { const b = el.getBoundingClientRect(); return { left: b.left, right: b.right, top: b.top, bottom: b.bottom, width: b.width, height: b.height }; };
  const form = host.querySelector('form[action="?/subscribe"]');
  const chip = form?.querySelector(`span[title="${urn}"]`);
  const copies = ['Copy URN', 'Copy URL'].map((name) => form?.querySelector(`button[aria-label="${name}"]`));
  const select = form?.querySelector('select#subRole');
  const add = [...(form?.querySelectorAll('button[type=submit]') ?? [])][0];
  return {
    hasForm: !!form,
    hasChip: !!chip,
    form: form ? box(form) : null,
    chipText: chip?.textContent?.trim() ?? null,
    // What the reader actually sees of the URN: the width of the chip's text box, and whether it is cut.
    chipWidth: chip ? chip.clientWidth : 0,
    chipCut: chip ? chip.scrollWidth > chip.clientWidth + 1 : null,
    copies: copies.map((b, i) => (b ? { name: ['Copy URN', 'Copy URL'][i], box: box(b) } : null)),
    select: select ? box(select) : null,
    add: add ? box(add) : null,
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}

if (process.env.SUBSCRIPTIONS_SHOTS) mkdirSync(process.env.SUBSCRIPTIONS_SHOTS, { recursive: true });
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
    for (const width of WIDTHS) {
      const label = `${width}px ${scheme}`;
      let pageErrors = [];
      let page;
      let navigations = 0;
      const reloadMark = reloads.mark();
      try {
        // portal#3591: a Vite re-optimisation can reload the page while it opens; `openFixture` drops that page and opens again.
        page = await reloads.openFixture(async () => {
          const opened = await browser.newPage({ viewport: { width, height: 900 } });
          navigations = 0;
          pageErrors = [];
          try {
            opened.on('framenavigated', (f) => { if (f === opened.mainFrame()) navigations += 1; });
            opened.on('pageerror', (e) => { pageErrors.push(String(e)); });
            await opened.route('**/__subscriptions_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Subscriptions fixture</title>' }));
            await opened.goto(new URL('/__subscriptions_fixture', origin).href);
            await opened.evaluate(({ css, dark }) => {
              // The page sits in the /app content column: 16px gutters on a phone.
              document.body.innerHTML = `<style>${css}</style><main id="host" style="margin: 0 16px;"></main>`;
              document.documentElement.classList.toggle('dark', dark);
              document.documentElement.style.background = document.body.style.background = dark ? '#09090b' : '#fafafa';
              document.body.style.color = dark ? '#fafafa' : '#18181b';
            }, { css, dark: scheme === 'dark' });
            await opened.evaluate(async () => {
              const { mountSubscriptionsAddForm } = await import('/src/lib/test/fixtures/subscriptions-add-form-harness.ts');
              window.unmountPage = await mountSubscriptionsAddForm(document.getElementById('host'));
            });
            await opened.waitForSelector('#host form[action="?/subscribe"]');
            await opened.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
          } catch (e) { await opened.close().catch(() => {}); throw e; }
          return opened;
        }, { label });
        assert.equal(navigations, 1, `${label}: the page reloaded ${navigations - 1} time(s) under the mount`);

        const got = await page.evaluate(measure, ORG_URN);
        assert.ok(got.hasForm, `${label}: precondition: the Add form did not render`);
        assert.ok(got.hasChip, `${label}: precondition: no URN chip titled ${ORG_URN} in the Add form (is an organization chosen?)`);
        // The chip shows the URN without its `hrn:org:` scheme and type; the whole value is in its title.
        assert.ok(got.chipText && ORG_URN.endsWith(got.chipText), `${label}: the chip reads ${JSON.stringify(got.chipText)}, not the URN`);
        // Readable: the text box is not collapsed, and the form has room for all of the URN, so nothing is cut.
        assert.ok(got.chipWidth > 0, `${label}: the URN text box is collapsed to ${got.chipWidth}px`);
        assert.equal(got.chipCut, false, `${label}: the URN is cut off although the form has room for all of it`);
        assert.ok(got.pageOverflow <= 0, `${label}: the page scrolls sideways by ${got.pageOverflow}px`);
        for (const copy of got.copies) {
          assert.ok(copy, `${label}: a copy button is missing from the chip`);
          assert.ok(copy.box.left >= got.form.left - 0.5 && copy.box.right <= got.form.right + 0.5, `${label}: ${copy.name} lies outside the form (${copy.box.left}-${copy.box.right} vs ${got.form.left}-${got.form.right})`);
        }
        // The chip's copy buttons sit with it, not floating apart: they follow the text on its row.
        const [urnBtn, urlBtn] = got.copies;
        assert.ok(urlBtn.box.left >= urnBtn.box.right - 0.5, `${label}: Copy URL is not beside Copy URN`);
        assert.ok(Math.abs(urlBtn.box.top - urnBtn.box.top) < 4, `${label}: the two copy buttons are on different rows`);
        // The Role select and the Add button stay inside the form too.
        assert.ok(got.select.right <= got.form.right + 0.5 && got.add.right <= got.form.right + 0.5, `${label}: Role or Add lies outside the form`);
        if (width < 640) {
          // Phone: the organization takes the whole row, whatever its name, and Role and Add wrap beneath it.
          assert.ok(got.select.top >= got.copies[0].box.bottom && got.add.top >= got.copies[0].box.bottom, `${label}: Role and Add are not on their own row under the organization`);
        }
        if (width >= 640) {
          // 1280: unchanged: organization, Role and Add share one row.
          assert.ok(got.select.top < got.copies[0].box.bottom, `${label}: the Role select is below the organization column, the one-row form changed`);
          assert.ok(got.add.top < got.copies[0].box.bottom, `${label}: the Add button is below the organization column, the one-row form changed`);
          assert.ok(got.select.left > got.copies[1].box.right, `${label}: the Role select does not sit to the right of the organization column`);
        }
        if (process.env.SUBSCRIPTIONS_SHOTS) {
          await page.screenshot({ path: join(process.env.SUBSCRIPTIONS_SHOTS, `subscriptions-add-${width}-${scheme}.png`), clip: { x: 0, y: 0, width, height: 360 } });
        }
        await page.evaluate(async () => { window.unmountPage(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
        assert.deepEqual(pageErrors, [], `${label}: the page raised uncaught errors`);
        const reloaded = reloads.explain(reloadMark, label);
        if (reloaded) throw reloaded;
        console.log(`ok ${label}: chip reads ${ORG_URN} (${got.chipWidth}px), copy buttons inside the form, no sideways scroll`);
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
