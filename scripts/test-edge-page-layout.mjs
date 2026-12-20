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
  // instead of the pass silently running with the rule still in place. portal#3527: only a STANDALONE rule is
  // stripped: one that starts the stylesheet or follows a `}` or `;` (comments between are skipped only when they too
  // sit at such a boundary), or sits directly inside an at-rule block (`@layer base {`, `@media … {`). A `{` that opens
  // a style rule is not a boundary, so a nested `.x { fieldset {…} }` stays; known limit: a nested rule after a
  // declaration or another rule (`.x { color: red; fieldset {…} }`) follows a `;` or `}` and is still stripped, which
  // is not a shape app.css has. The tail of `a, fieldset {…}`,
  // `a, /* c */ fieldset {…}` or `.x fieldset {…}` is never cut off (which would leave `a,` or `.x` glued to the next
  // rule). Every standalone match is removed. That is proved on fixture CSS below, before any page is mounted.
  // A bare fieldset is also measured in each pass (a positive control), placed next to the page's own fieldset so a
  // rule scoped to the page's ancestors (`main fieldset {…}`) reaches it as well: 0px with the global rule,
  // min-content without it, so a pass that still carries a rule keeping fieldsets at 0px is named, not trusted.
  // The pieces, named. A boundary is the start of the sheet, a `}` or `;`, or the `{` of an at-rule block. A comment is
  // one comment: its body may not contain `*/`, so the group cannot reach back over a selector to an earlier comment.
  const BOUNDARY = String.raw`(?:^|[};]|@(?:layer|media|supports|container|scope|starting-style)\b[^{};]*\{)`;
  const COMMENT = String.raw`\s*\/\*(?:(?!\*\/)[\s\S])*\*\/`;
  const RULE = String.raw`fieldset\s*\{\s*min-width:\s*0(?:px)?;?\s*\}`;
  // The lookahead goes first, so the lookbehind is tried only where such a rule begins.
  const GLOBAL_FIELDSET_RULE = new RegExp(String.raw`(?=\s*${RULE})(?<=${BOUNDARY}(?:${COMMENT})*)\s*${RULE}`);
  const stripGlobalFieldsetRule = (source) => source.replace(new RegExp(GLOBAL_FIELDSET_RULE.source, 'g'), '');
  const squash = (source) => source.replace(/\s+/g, ' ').trim();
  for (const [input, want] of [
    ['fieldset { min-width: 0; }', ''],
    ['a, fieldset { min-width: 0; }', 'a, fieldset { min-width: 0; }'],
    ['.x fieldset { min-width: 0; }', '.x fieldset { min-width: 0; }'],
    ['main fieldset { min-width: 0; }', 'main fieldset { min-width: 0; }'],
    ['fieldset{min-width:0}\np{color:red}\nfieldset{min-width:0}', 'p{color:red}'],
    ['/* note */ fieldset { min-width: 0; }', '/* note */'],
    ['@layer base { fieldset { min-width: 0; } }', '@layer base { }'],
    // portal#3531: shapes the strip must leave alone, or take, that the table did not cover.
    ['.x { fieldset { min-width: 0; } }', '.x { fieldset { min-width: 0; } }'],
    ['a, /* c */ fieldset { min-width: 0; }', 'a, /* c */ fieldset { min-width: 0; }'],
    ['a,fieldset{min-width:0}', 'a,fieldset{min-width:0}'],
    [':is(a, fieldset) { min-width: 0; }', ':is(a, fieldset) { min-width: 0; }'],
    ['fieldset { min-width: 0; color: red; }', 'fieldset { min-width: 0; color: red; }'],
    ['@import url(x.css); fieldset { min-width: 0; }', '@import url(x.css);'],
    // portal#3531 (BLIND): a comment is skipped only as one comment; two comments with a selector between them are not one.
    ['a { } /* x */ b, /* c */ fieldset { min-width: 0; }', 'a { } /* x */ b, /* c */ fieldset { min-width: 0; }'],
    ['@media (min-width: 1px) { fieldset { min-width: 0; } }', '@media (min-width: 1px) { }'],
    ['@supports (display: grid) { fieldset { min-width: 0; } }', '@supports (display: grid) { }'],
    ['@layer base { /* c */ fieldset { min-width: 0; } }', '@layer base { /* c */ }'],
    ['a { } /* c */ fieldset { min-width: 0; }', 'a { } /* c */'],
    ['@import url(x.css); /* c */ fieldset { min-width: 0; }', '@import url(x.css); /* c */'],
  ]) {
    const got = squash(stripGlobalFieldsetRule(input));
    if (got !== want) failures.push(`strip fixture: ${JSON.stringify(input)} became ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
  }
  assert.match(css, GLOBAL_FIELDSET_RULE, "app.css's global fieldset min-width rule was not found in the compiled CSS (it moved, was reworded or was merged into a selector list)");
  const PASSES = [
    { tag: '', css, globalRule: true, widths: [390, 1280], schemes: ['light', 'dark'] },
    { tag: ', page class alone', css: stripGlobalFieldsetRule(css), globalRule: false, widths: [390], schemes: ['light'] },
  ];
  browser = await chromium.launch({ headless: true });

  // portal#3527: a rule the strip must leave alone still applies in a browser after it ran, and a plain one does not.
  for (const [fixtureCss, want, why] of [
    ['a, fieldset { min-width: 0; } fieldset { min-width: 0; }', '0px', 'the `a, fieldset` rule must survive the strip'],
    ['fieldset { min-width: 0; }', 'min-content', 'the plain rule must be gone after the strip'],
    ['main fieldset { min-width: 0; } fieldset { min-width: 0; }', '0px', 'the ancestor-scoped `main fieldset` rule must survive the strip'],
  ]) {
    const fixturePage = await browser.newPage();
    try {
      await fixturePage.setContent(`<style>${stripGlobalFieldsetRule(fixtureCss)}</style><main><fieldset><div style="min-width:500px">x</div></fieldset></main>`);
      const minWidth = await fixturePage.evaluate(() => getComputedStyle(document.querySelector('fieldset')).minWidth);
      if (minWidth !== want) failures.push(`strip fixture in a browser: min-width ${minWidth}, expected ${want} (${why})`);
    } finally {
      await fixturePage.close();
    }
  }

  for (const pass of PASSES) {
    for (const width of pass.widths) {
      for (const scheme of pass.schemes) {
        for (const { name, shape, canWrite, clauses } of VARIANTS) {
          const label = `${width}px ${scheme}, ${name}${pass.tag}`;
          const page = await browser.newPage({ viewport: { width, height: 844 } });
          const pageErrors = [];
          page.on('pageerror', (e) => pageErrors.push(String(e)));
          try {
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
                bareFieldsetMinWidth: (() => {
                  // Beside the page's own fieldset, so a rule scoped to its ancestors reaches it too (portal#3527).
                  const bare = document.createElement('fieldset');
                  if (fieldset) fieldset.after(bare); else document.body.appendChild(bare);
                  const w = getComputedStyle(bare).minWidth;
                  bare.remove();
                  return w;
                })(),
                // A control inside the disabled fieldset is itself disabled, at every depth the builder rendered. Every
                // kind the form draws (text inputs, selects, textareas, buttons including add and save), not only Remove.
                controls: fieldset
                  ? [...fieldset.querySelectorAll('input:not([type=hidden]), select, textarea, button')].map((c) => ({ kind: c.tagName.toLowerCase(), name: (c.getAttribute('aria-label') ?? c.textContent ?? '').trim(), disabled: c.matches(':disabled') }))
                  : [],
              };
            });
            if (process.env.EDGE_SHOTS) await page.screenshot({ fullPage: true, path: join(process.env.EDGE_SHOTS, `edge-${width}-${scheme}-${name.replaceAll(' ', '-')}${pass.globalRule ? '' : '-page-class-alone'}.png`) });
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
              // portal#3463/#3478/#3525: a fieldset is min-content wide unless something sets min-width 0. Two things do:
              // app.css's global rule and the page's own min-w-0 class. In the main pass both are present, so this kills an
              // override on the page; the rule's removal is caught by the assert on its text above, and removing the class
              // alone by the "page class alone" pass, which strips the global rule first.
              if (got.fieldset.minWidth !== '0px') failures.push(`${label}: the form's fieldset has min-width ${got.fieldset.minWidth}, not 0px`);
              const wantBare = pass.globalRule ? '0px' : 'min-content';
              if (got.bareFieldsetMinWidth !== wantBare) failures.push(`${label}: a bare fieldset has min-width ${got.bareFieldsetMinWidth}, expected ${wantBare} (the global rule was ${pass.globalRule ? 'lost' : 'not fully removed from the stripped pass'})`);
              // The read-only mount (canWriteMemory false) disables the whole fieldset and still fits.
              if (got.fieldset.disabled !== !canWrite) failures.push(`${label}: the form's fieldset is ${got.fieldset.disabled ? 'disabled' : 'enabled'} when the memory is ${canWrite ? 'writable' : 'read-only'}`);
            }
            // The controls the form must draw, by accessible name: each is present first (a missing one would make "all
            // disabled" or "all enabled" vacuous for it), then checked on both sides. Save edge is left out of the
            // writable side: it is legitimately disabled while the form is invalid or submitting.
            for (const want of ['Remove clause', 'Add clause', 'Add group', 'Save edge']) {
              if (!got.controls.some((c) => c.name.includes(want))) failures.push(`${label}: the form has no "${want}" control (the page structure changed)`);
            }
            for (const kind of ['input', 'select']) {
              if (!got.controls.some((c) => c.kind === kind)) failures.push(`${label}: the form has no ${kind} to check (the page structure changed)`);
            }
            if (!canWrite) {
              const enabled = got.controls.filter((c) => !c.disabled);
              if (enabled.length > 0) failures.push(`${label}: ${enabled.length} of ${got.controls.length} controls are still enabled in the read-only form (${[...new Set(enabled.map((c) => c.name || c.kind))].join(', ')})`);
            } else {
              // A nested disabled fieldset would leave the outer one enabled and still lock a clause: not caught by the check on the fieldset above.
              const locked = got.controls.filter((c) => c.disabled && !c.name.includes('Save edge'));
              if (locked.length > 0) failures.push(`${label}: ${locked.length} controls are disabled in the writable form (${[...new Set(locked.map((c) => c.name || c.kind))].join(', ')})`);
            }
            // Reported with the layout failures, not thrown: a throw here would drop everything collected so far.
            if (pageErrors.length > 0) failures.push(`${label}: the page raised uncaught errors: ${pageErrors.join(' | ')}`);
          } catch (e) {
            // A throw while mounting, or no clause button appearing, is reported with this page's own errors: they are often its cause.
            failures.push(`${label}: the check threw: ${e instanceof Error ? e.message.split('\n')[0] : e}${pageErrors.length ? ` (page errors: ${pageErrors.join(' | ')})` : ''}`);
          } finally {
            await page.close();
          }
        }
      }
    }
  }
  assert.deepEqual(failures, []);
} finally {
  await browser?.close();
  await server.close();
}
