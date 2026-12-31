// portal#2235: the App's Questions list must stay inside the screen at a phone (390px) and a desktop (1280px), in light and in
// dark. jsdom has no layout engine, so this is real Chromium, like test-tickers-layout: the real page is mounted through Vite
// with the compiled app.css, in the 308px content column a 390px viewport leaves.
// Setup: pnpm exec playwright install chromium
// Run: pnpm test:questions-layout            (screenshots land in shots/questions-<view>-<width>-<scheme>.png)
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { createServer } from 'vite';
import { chromium } from 'playwright';

// The first import of the harness makes Vite re-optimize dependencies and reload the page; a setup that a reload interrupts starts again.
const RELOADED = /Execution context was destroyed|navigation/i;
const VIEWS = ['list', 'empty-no-log', 'setup-single', 'setup-withheld', 'setup-refused', 'empty-no-match', 'failed', 'ask', 'ask-no-deciders', 'ask-ambiguous'];

async function mountView(page, origin, css, width, view) {
  // Registered once per page, not once per retry.
  await page.route('**/__blank', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>layout</title>' }));
  for (let attempt = 0; ; attempt++) {
    try {
      await page.goto(new URL('/__blank', origin).href);
      await page.evaluate((css) => {
        document.head.innerHTML = '';
        document.body.innerHTML = `<style>${css}</style><main id="col"></main>`;
      }, css);
      await page.addStyleTag({ content: `#col { width: ${width === 390 ? 308 : 1000}px; margin: 40px; }` });
      await page.evaluate(async (view) => {
        const { mountQuestions } = await import('/src/lib/test/fixtures/questions-harness.ts');
        mountQuestions(document.getElementById('col'), view);
      }, view);
      return;
    } catch (e) {
      if (attempt >= 5 || !RELOADED.test(String(e))) throw e;
    }
  }
}

mkdirSync('shots', { recursive: true });
const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  for (const width of [390, 1280]) {
    for (const view of VIEWS) {
      for (const scheme of ['light', 'dark']) {
        const page = await browser.newPage({ viewport: { width, height: 900 } });
        await mountView(page, origin, css, width, view);
        await page.evaluate((dark) => {
          document.documentElement.classList.toggle('dark', dark);
          document.documentElement.style.background = document.body.style.background = dark ? '#09090b' : '#fafafa';
        }, scheme === 'dark');
        await page.waitForSelector('h1');
        const label = `${view} (${scheme}) at ${width}px`;
        const got = await page.evaluate(() => {
          const vw = document.documentElement.clientWidth;
          const scroller = document.querySelector('[data-testid="data-table-scroller"]');
          const statusRegions = document.querySelectorAll('[role=status]').length;
          const heads = [...document.querySelectorAll('th')].map((th) => th.textContent?.trim() ?? '');
          const controls = [...document.querySelectorAll('select, nav a, form button, input[type=checkbox], input[type=search]')].map((el) => {
            const b = el.getBoundingClientRect();
            return { tag: el.tagName, left: b.left, right: b.right };
          });
          return { vw, scrollWidth: document.documentElement.scrollWidth, scroller: !!scroller, statusRegions, heads, controls };
        });
        assert.equal(got.vw, width, `${label}: the viewport is not ${width}px wide (${got.vw})`);
        assert.equal(got.scrollWidth, width, `${label}: the page overflows sideways (${got.scrollWidth} > ${width})`);
        for (const c of got.controls) assert.ok(c.left >= 0 && c.right <= width, `${label}: a ${c.tag} control is cut off (${c.left.toFixed(0)}..${c.right.toFixed(0)})`);
        assert.equal(got.statusRegions, 1, `${label}: exactly one status region (it is always mounted), got ${got.statusRegions}`);
        if (view === 'list') {
          assert.ok(got.heads.includes('Code') && got.heads.includes('Question'), `${label}: the Code and Question columns must render`);
          assert.equal(await page.locator('tbody tr').count(), 5, `${label}: five rows`);
          // portal#3247: the server's 200-character cap counts code points. A native maxlength counts UTF-16 units and would cut
          // 150 emoji to 100 without a word, so the cap is checked with real keyboard input in real Chromium.
          assert.equal(await page.locator('input[type=search][name=search]').count(), 1, `${label}: one search box`);
          const box = page.locator('input[type=search][name=search]');
          await box.focus();
          await page.keyboard.insertText('\u{1F600}'.repeat(150));
          assert.equal([...(await box.inputValue())].length, 150, `${label}: 150 emoji typed into the search box must all stay (a native maxlength keeps 100)`);
          await page.keyboard.insertText('\u{1F600}'.repeat(100));
          const kept = [...(await box.inputValue())];
          assert.equal(kept.length, 200, `${label}: the box stops at exactly 200 code points, got ${kept.length}`);
          assert.ok(kept.every((c) => c === '\u{1F600}'), `${label}: the cap never splits a character`);
          // The server trims before it counts, so a leading space must not cost a character either.
          await box.fill('');
          await page.keyboard.insertText(` ${'a'.repeat(200)}`);
          assert.equal(await box.inputValue(), ` ${'a'.repeat(200)}`, `${label}: a space plus 200 characters must all stay`);
        }
        await page.screenshot({ path: `shots/questions-${view}-${width}-${scheme}.png`, fullPage: true });
        await page.close();
      }
    }
  }
  console.log('questions layout: ok');
} finally {
  await browser?.close();
  await server.close();
}
