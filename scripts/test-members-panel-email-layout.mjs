// portal#3336, portal#3357: the line under a member's name (GitHub handle, else email) stays
// inside its column in the App members panel, so it never paints over the role select or the
// "Saving <role>…" line, and it breaks inside a word only when it has to. Real Chromium, the compiled
// app CSS and the REAL AppMembersPanel, idle and with a role change held open, at 390 and
// 1280px, light and dark. Synthetic data: no server.
//
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:members-panel-email-layout  (MEMBERS_EMAIL_SHOTS=<dir> saves screenshots)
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
  cacheDir: 'node_modules/.vite-members-panel-email-layout',
  // portal#2818: without `include` a cold cacheDir finds @sveltejs/kit mid-mount and reloads.
  optimizeDeps: {
    entries: ['src/lib/test/fixtures/members-panel-urn-layout-harness.ts'],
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
const reloads = watchViteReloads(server);
const shots = process.env.MEMBERS_EMAIL_SHOTS;
if (shots) mkdirSync(shots, { recursive: true });

/**
 * The text each leg expects on the member line. Made-up addresses and handles only.
 * Mirrors MEMBER_LINES in the harness; a mismatch fails the "line is on screen" precondition.
 */
const LINES = {
  email: 'ada.lovelace.with.a.long.address@example-organization.com',
  handle: '@adalovelacewithaverylonggithubhandle123',
  hyphen: 'alpha-admin@e2e.test',
};

/** The line's painted text (not its box, which the overflow escapes) against its column and neighbours. */
function measure(expected) {
  const line = [...document.querySelectorAll('#host p')].find((p) => p.textContent.trim() === expected);
  if (!line) return null;
  const range = document.createRange();
  range.selectNodeContents(line);
  const text = [...range.getClientRects()];
  // The painted lines, as strings: a character whose top moves down starts a new one.
  const node = line.firstChild;
  const rows = [];
  let top = -Infinity;
  for (let i = 0; i < node.length; i++) {
    range.setStart(node, i);
    range.setEnd(node, i + 1);
    const r = range.getBoundingClientRect();
    if (r.width === 0) continue;
    if (r.top > top + r.height / 2) { rows.push(''); top = r.top; }
    rows[rows.length - 1] += node.data[i];
  }
  const select = document.querySelector('#host select[data-user-id="u2"]');
  const saving = [...document.querySelectorAll('#host form p')].find((p) => p.textContent.includes('Saving'));
  const hits = (el) => {
    if (!el) return false;
    const b = el.getBoundingClientRect();
    return text.some((r) => r.left < b.right - 0.5 && r.right > b.left + 0.5 && r.top < b.bottom - 0.5 && r.bottom > b.top + 0.5);
  };
  return {
    select: !!select && select.getBoundingClientRect().width > 0,
    textWidth: Math.max(0, ...text.map((r) => r.width)),
    textRight: Math.max(...text.map((r) => r.right)),
    columnRight: line.parentElement.getBoundingClientRect().right,
    columnWidth: line.parentElement.getBoundingClientRect().width,
    rows,
    saving: !!saving,
    overSelect: hits(select),
    overSaving: hits(saving),
    pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  };
}

let browser;
const failures = [];
try {
  await server.listen();
  const origin = server.resolvedUrls?.local[0];
  assert.ok(origin, 'the Vite server reported no local URL');
  const cssResponse = await fetch(new URL('src/app.css?direct', origin));
  assert.ok(cssResponse.ok, `app.css?direct fetch failed: ${cssResponse.status}`);
  const css = await cssResponse.text();
  browser = await chromium.launch({ headless: true });

  for (const width of [390, 1280]) {
    for (const scheme of ['light', 'dark']) {
      for (const [kind, pending] of Object.keys(LINES).flatMap((k) => [[k, false], [k, true]])) {
        const label = `${width}px ${scheme} ${kind} ${pending ? 'pending' : 'idle'}`;
        let pageErrors = [];
        let page;
        const reloadMark = reloads.mark();
        try {
          // portal#3591: a Vite re-optimisation can reload the page while it opens; `openFixture` drops that page and opens again.
          page = await reloads.openFixture(async () => {
            const opened = await browser.newPage({ viewport: { width, height: 500 } });
            pageErrors = [];
            try {
              opened.on('pageerror', (e) => pageErrors.push(String(e)));
              await opened.route('**/__members_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Members panel fixture</title>' }));
              await opened.goto(new URL('/__members_fixture', origin).href);
              await opened.evaluate(({ css, dark }) => {
                document.body.innerHTML = `<style>${css}</style><main id="host" style="margin: 0 16px;"></main>`;
                document.documentElement.classList.toggle('dark', dark);
                document.documentElement.style.background = document.body.style.background = dark ? '#09090b' : '#fafafa';
                document.body.style.color = dark ? '#fafafa' : '#18181b';
              }, { css, dark: scheme === 'dark' });
              await opened.evaluate(async ([p, k]) => {
                const { mountMemberRow } = await import('/src/lib/test/fixtures/members-panel-urn-layout-harness.ts');
                await mountMemberRow(document.getElementById('host'), p, k);
              }, [pending, kind]);
              await opened.evaluate(async () => { await document.fonts.ready; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
            } catch (e) { await opened.close().catch(() => {}); throw e; }
            return opened;
          }, { label });
          const got = await page.evaluate(measure, LINES[kind]);
          if (shots) await page.screenshot({ path: join(shots, `members-${kind}-${width}-${scheme}-${pending ? 'pending' : 'idle'}.png`) });
          console.log(`${label}: ${JSON.stringify(got)}`);
          // Preconditions: with no member select or no painted email, the overlap checks below would pass on nothing.
          assert.ok(got, `${label}: precondition: no member line reads "${LINES[kind]}" (do LINES and the harness's MEMBER_LINES still match?)`);
          assert.ok(got.select, `${label}: precondition: the member's role select is on screen`);
          assert.ok(got.textWidth > 0, `${label}: precondition: the line paints`);
          // The rows come from the line's first text node, so they must add up to the whole line.
          assert.equal(got.rows.join(''), LINES[kind], `${label}: precondition: the measured rows are the whole line: ${got.rows.join('|')}`);
          assert.equal(got.saving, pending, `${label}: precondition: the Saving line shows only while pending`);
          assert.deepEqual(pageErrors, [], `${label}: uncaught page errors`);
          if (got.textRight > got.columnRight + 0.5) failures.push(`${label}: the line runs past its column (${got.textRight} > ${got.columnRight})`);
          if (got.overSelect) failures.push(`${label}: the line is under the role select`);
          if (got.overSaving) failures.push(`${label}: the line is under the Saving line`);
          if (got.pageOverflow > 0) failures.push(`${label}: the page scrolls sideways by ${got.pageOverflow}px`);
          // Desktop is unchanged: there is room, so the text stays on one line.
          if (width === 1280 && got.rows.length !== 1) failures.push(`${label}: the line wraps at desktop width`);
          // At phone width every line has to wrap: one that fits would prove nothing, and one that stays on a
          // row by overflowing is the regression. Recorded, not thrown, so the failures above are still reported.
          if (width === 390 && got.rows.length === 1) {
            failures.push(`${label}: the line does not wrap at this width (column ${got.columnWidth}px): ${got.rows[0]}`);
          // portal#3357: the hyphen is room enough to wrap, so no word is split.
          } else if (width === 390 && kind === 'hyphen' && got.rows.join('|') !== 'alpha-|admin@e2e.test') {
            failures.push(`${label}: split inside a word: ${got.rows.join('|')} (column ${got.columnWidth}px)`);
          }
          const reloaded = reloads.explain(reloadMark, label);
          if (reloaded) throw reloaded;
        } catch (e) {
          // portal#2818: with a reload under the leg, the failure is its symptom: throw the named cause.
          throw reloads.explain(reloadMark, label, e);
        } finally {
          await page?.close().catch(() => {});
        }
      }
    }
  }
} finally {
  await browser?.close();
  await server.close();
}
assert.deepEqual(failures, [], failures.join('\n'));
console.log('ok: the member line stays in its column');
