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
// portal#3478: a variant is data, not a shape name remapped by string comparison.
// portal#3525: `clauses` is the number of leaf conditions in the fixture's rule (one "Remove clause" button each),
// read off CONDITIONS in the harness: flat and long name 2, nested and twice nested 4, three deep 5. An exact
// count, so a nesting level that stops rendering fails here and does not slip past a floor of 2.
const VARIANTS = [
  { name: 'flat', shape: 'flat', canWrite: true, clauses: 2 },
  { name: 'nested', shape: 'nested', canWrite: true, clauses: 4 },
  { name: 'twice nested', shape: 'twice nested', canWrite: true, clauses: 4 },
  { name: 'three deep', shape: 'three deep', canWrite: true, clauses: 5 },
  { name: 'long name', shape: 'long name', canWrite: true, clauses: 2 },
  { name: 'read-only', shape: 'nested', canWrite: false, clauses: 4 },
  { name: 'read-only three deep', shape: 'three deep', canWrite: false, clauses: 5 },
];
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
  // as a layout symptom; name it here so the cause is loud. This only says the utility was compiled (the rest
  // of the app uses it too), not that the page's fieldset carries it: that is the computed min-width check below.
  assert.match(css, /\.min-w-0(?![\w-])/, 'the compiled app CSS has no .min-w-0 rule (a Tailwind scan miss)');
  // portal#3525: two things keep the page's fieldset from being min-content wide, and each is checked ALONE.
  // app.css's global `fieldset { min-width: 0 }` covers every form wrapper in the app; the page's own `min-w-0`
  // class is meant to hold without it. The second pass below strips the global rule from the CSS the page gets, so
  // removing the class then fails. The rule's text is asserted first: if app.css rewrites it, this fails loudly
  // instead of the pass silently running with the rule still in place.
  const GLOBAL_FIELDSET_RULE = /fieldset\s*\{\s*min-width:\s*0(?:px)?;?\s*\}/;
  assert.match(css, GLOBAL_FIELDSET_RULE, "app.css's global fieldset min-width rule was not found in the compiled CSS (it moved or was reworded)");
  const PASSES = [
    { tag: '', css, widths: [390, 1280], schemes: ['light', 'dark'] },
    { tag: ', page class alone', css: css.replace(GLOBAL_FIELDSET_RULE, ''), widths: [390], schemes: ['light'] },
  ];
  browser = await chromium.launch({ headless: true });

  for (const pass of PASSES) {
    for (const width of pass.widths) {
      for (const scheme of pass.schemes) {
        for (const { name, shape, canWrite, clauses } of VARIANTS) {
          const label = `${width}px ${scheme}, ${name}${pass.tag}`;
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
          }, { css: pass.css, dark: scheme === 'dark' });
          await page.evaluate(async ({ shape, canWrite }) => {
            const { mountEdgePage } = await import('/src/lib/test/fixtures/edge-page-layout-harness.ts');
            await mountEdgePage(document.getElementById('fixture'), shape, { canWriteMemory: canWrite });
            await document.fonts.ready;
          }, { shape, canWrite });
          await page.locator('button[aria-label="Remove clause"]').first().waitFor();
          const got = await page.evaluate(() => {
            const form = document.querySelector('form')?.getBoundingClientRect();
            const fieldset = document.querySelector('fieldset:has(> form)');
            const buttons = [...document.querySelectorAll('button[aria-label="Remove clause"]')];
            return {
              clauses: buttons.length,
              scrollWidth: document.documentElement.scrollWidth,
              form: form ? { left: Math.round(form.left), right: Math.round(form.right), width: Math.round(form.width) } : null,
              fieldset: fieldset ? { disabled: fieldset.disabled, minWidth: getComputedStyle(fieldset).minWidth } : null,
              // A control inside the disabled fieldset is itself disabled, at every depth the builder rendered. Every
              // kind the form draws (text inputs, selects, textareas, buttons including add and save), not only Remove.
              controls: fieldset
                ? [...fieldset.querySelectorAll('input:not([type=hidden]), select, textarea, button')].map((c) => ({ kind: c.tagName.toLowerCase(), disabled: c.matches(':disabled') }))
                : [],
            };
          });
          if (process.env.EDGE_SHOTS) await page.screenshot({ fullPage: true, path: join(process.env.EDGE_SHOTS, `edge-${width}-${scheme}-${name.replaceAll(' ', '-')}.png`) });
          if (got.clauses !== clauses) failures.push(`${label}: the builder shows ${got.clauses} clauses, expected ${clauses} (a nesting level stopped rendering, or the fixture changed)`);
          console.log(`${label}: minWidth ${got.fieldset?.minWidth}, scrollWidth ${got.scrollWidth}, form ${got.form ? `${got.form.left}..${got.form.right}` : 'missing'}`);
          if (got.scrollWidth !== width) failures.push(`${label}: the page scrolls sideways (${got.scrollWidth} > ${width})`);
          // portal#3463: the form stays inside the viewport, not only the document's scroll width: both edges and a real width.
          if (!got.form) failures.push(`${label}: the page rendered no form`);
          else if (got.form.left < 0 || got.form.right > width || got.form.width <= 0) {
            failures.push(`${label}: the form leaves the viewport (left ${got.form.left}, right ${got.form.right}, width ${got.form.width}, viewport ${width})`);
          }
          // The fieldset must exist before its properties mean anything: a structure change is a named failure, not an undefined.
          if (!got.fieldset) failures.push(`${label}: no fieldset wraps the form (the page structure changed)`);
          else {
            // portal#3463/#3478: a fieldset is min-content wide unless something sets min-width 0. In the app that is
            // app.css's global fieldset rule (the page's own min-w-0 is redundant with it), so this kills removing that
            // rule or an override on the page, not the page's class alone.
            if (got.fieldset.minWidth !== '0px') failures.push(`${label}: the form's fieldset has min-width ${got.fieldset.minWidth}, not 0px`);
            // The read-only mount (canWriteMemory false) disables the whole fieldset and still fits.
            if (got.fieldset.disabled !== !canWrite) failures.push(`${label}: the form's fieldset is ${got.fieldset.disabled ? 'disabled' : 'enabled'} when the memory is ${canWrite ? 'writable' : 'read-only'}`);
          }
          if (!canWrite) {
            // A kind that is absent would make "all disabled" vacuous for it, so each must be present first.
            for (const kind of ['input', 'select', 'button']) {
              if (!got.controls.some((c) => c.kind === kind)) failures.push(`${label}: the form has no ${kind} to check as disabled (the page structure changed)`);
            }
            const enabled = got.controls.filter((c) => !c.disabled);
            if (enabled.length > 0) failures.push(`${label}: ${enabled.length} of ${got.controls.length} controls are still enabled in the read-only form (${[...new Set(enabled.map((c) => c.kind))].join(', ')})`);
          }
          // Reported with the layout failures, not thrown: a throw here would drop everything collected so far.
          if (pageErrors.length > 0) failures.push(`${label}: the page raised uncaught errors: ${pageErrors.join(' | ')}`);
          await page.close();
        }
      }
    }
  }
  assert.deepEqual(failures, []);
} finally {
  await browser?.close();
  await server.close();
}
