// portal#3461: a `<fieldset disabled>` wrapper does not widen the page at 390px. A fieldset's default
// min-width is its content's min-content, so one wide-but-scrollable child (a table in overflow-x-auto or a
// truncated URN) widened the whole page (#3452 fixed the edge page alone). One base rule in
// src/app.css covers every wrapper; this measures it with the compiled app CSS in real Chromium, inside the
// /app shell's row, for the shapes the wrapping pages hold (RuleEditor, TemplatesManager, AppMemoryCreate,
// tasks/new, nodes/new, memory settings, node page, flow page).
// Setup: pnpm exec playwright install chromium
// Run:   pnpm test:fieldset-layout  (FIELDSET_SHOTS=<dir> saves screenshots)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { chromium } from 'playwright';

const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-fieldset-layout',
  server: { host: '127.0.0.1', port: 0 },
  plugins: [tailwindcss()],
});

const WIDE_TABLE = '<div class="overflow-x-auto"><table class="min-w-[900px] text-sm"><tr><td>name</td><td>value</td><td>a long column of content</td></tr></table></div>';
const URN = '<p class="truncate font-mono text-xs">hrn:node:hadronmemory.com:hadron-portal:findings:a-very-long-finding-name-that-never-breaks-on-a-phone</p>';
const INPUT = '<input class="w-full rounded border px-2 py-1" value="a field">';
const SHAPES = {
  'wide table': WIDE_TABLE,
  'truncated URN': URN,
  'plain field': INPUT,
};
// The forms the pages use: bare and bordered, disabled, and one enabled fieldset (the rule is for every fieldset).
const WRAPPERS = {
  'fieldset disabled': '<fieldset disabled class="space-y-3">',
  'fieldset disabled, bordered': '<fieldset disabled class="space-y-3 rounded border p-3">',
  'fieldset enabled': '<fieldset class="space-y-3">',
};
// Shapes whose content is wide: without the rule they MUST widen the page at 390px (the negative control below).
const WIDE = new Set(['wide table', 'truncated URN']);

if (process.env.FIELDSET_SHOTS) mkdirSync(process.env.FIELDSET_SHOTS, { recursive: true });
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
  browser = await chromium.launch({ headless: true });

  for (const width of [390, 1280]) {
    for (const scheme of ['light', 'dark']) {
      for (const [wrapperName, open] of Object.entries(WRAPPERS)) {
        for (const [shapeName, inner] of Object.entries(SHAPES)) {
          const label = `${width}px ${scheme}, ${wrapperName}, ${shapeName}`;
          const page = await browser.newPage({ viewport: { width, height: 844 } });
          await page.route('**/__fieldset_fixture', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fieldset fixture</title>' }));
          await page.goto(new URL('/__fieldset_fixture', origin).href);
          await page.evaluate(({ css, dark, html }) => {
            document.head.innerHTML = `<meta name="viewport" content="width=device-width, initial-scale=1"><style>${css}</style>`;
            document.documentElement.classList.toggle('dark', dark);
            document.body.className = 'bg-white text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100';
            // The /app shell's row: same classes as src/routes/app/+layout.svelte.
            document.body.innerHTML = '<main><div class="flex gap-4 px-4 py-8 sm:gap-8 sm:px-6">'
              + '<aside class="w-48 shrink-0 hidden sm:flex">Sidebar</aside>'
              + `<div class="min-w-0 flex-1"><form>${html}</form></div></div></main>`;
          }, { css, dark: scheme === 'dark', html: `${open}${inner}</fieldset>` });
          await page.evaluate(() => document.fonts.ready);
          const got = await page.evaluate(() => ({
            scrollWidth: document.documentElement.scrollWidth,
            fieldsetRight: Math.round(document.querySelector('fieldset').getBoundingClientRect().right),
          }));
          // Negative control: with the old default (the UA's min-width: min-content) the wide shapes widen the page. That proves
          // the fixture is wide and the check can fail; a vacuous pass would show here.
          if (width === 390 && WIDE.has(shapeName)) {
            await page.addStyleTag({ content: 'fieldset { min-width: min-content !important; }' });
            const control = await page.evaluate(() => document.documentElement.scrollWidth);
            if (control <= width) failures.push(`${label}: precondition: the wide fixture does not widen the page without the rule (${control})`);
          }
          if (process.env.FIELDSET_SHOTS) await page.screenshot({ fullPage: true, path: join(process.env.FIELDSET_SHOTS, `fieldset-${width}-${scheme}-${wrapperName.replace(/\W+/g, '-')}-${shapeName.replace(/\W+/g, '-')}.png`) });
          console.log(`${label}: scrollWidth ${got.scrollWidth}, fieldset right ${got.fieldsetRight}`);
          if (got.scrollWidth !== width) failures.push(`${label}: the page scrolls sideways (scrollWidth ${got.scrollWidth}, viewport ${width})`);
          if (got.fieldsetRight > width) failures.push(`${label}: the fieldset reaches past the viewport (right ${got.fieldsetRight} > ${width})`);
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
