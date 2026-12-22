// Authored text is shown inside the portal's own CSS: the real sanitizer profiles, the compiled app.css and the
// `prose` rules, in real Chromium. Whatever the sanitizer keeps, nothing inside an `authored-html` box may paint
// outside it and take a click meant for a control beside it. jsdom has no layout, so only this can see it.
//
// Each payload is first run WITHOUT the class (a control that must cover something, or the check proves nothing),
// then with it (nothing may be covered).
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const cssUrl = new URL('src/app.css?direct', origin);
  const cssResponse = await fetch(cssUrl);
  assert(cssResponse.ok, `CSS request failed: ${cssResponse.status} ${cssUrl}`);
  const css = await cssResponse.text();
  browser = await chromium.launch({ headless: true });

  const wrap = (n, open, close, inner) => Array.from({ length: n }).reduce((acc) => `${open}${acc}${close}`, inner);
  const link = '<a href="https://example.com/x">&nbsp;</a>';
  // Five levels of `div > h1` (prose sizes headings in em, so the size multiplies), four of `sup` (each moves its
  // content up by a multiple of that size), and a link that holds only a space: invisible, and on top.
  const nested = wrap(5, '<div><h1>', '</h1></div>', wrap(4, '<sup>', '</sup>', link));
  const PAYLOADS = [
    ['chat', 'nested heading + superscript offset', nested],
    ['email', 'nested heading + superscript offset', nested],
    // Vertical padding on an inline element paints and takes clicks without moving layout.
    // A table wider than its box must scroll inside it, not be cut off (containment clips): checked separately below.
    ['chat', 'large padding on an inline link', '<a href="https://example.com/x" style="padding:600px">x</a>'],
  ];

  for (const theme of ['light', 'dark']) {
    for (const [profile, name, html] of PAYLOADS) {
      for (const contained of [false, true]) {
        const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
        await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Authored text</title>' }));
        for (let attempt = 0; ; attempt++) {
          try {
            await page.goto(new URL('/__blank', origin).href);
            await page.evaluate(
              async ({ css, theme, html, profile, contained }) => {
                document.documentElement.classList.toggle('dark', theme === 'dark');
                const style = document.createElement('style');
                style.textContent = css;
                document.head.append(style);
                const { sanitizeChatHtml, sanitizeEmailHtml } = await import('/src/lib/markdown/authored-html.ts');
                const clean = profile === 'email' ? sanitizeEmailHtml(html) : sanitizeChatHtml(html);
                document.body.innerHTML = `<main style="margin:40px;width:600px">
                  <div style="display:flex;gap:8px"><button id="above-1">Above one</button><button id="above-2">Above two</button></div>
                  <div class="${contained ? 'authored-html ' : ''}prose prose-sm prose-zinc max-w-none dark:prose-invert" id="msg">${clean}</div>
                  <div style="display:flex;gap:8px"><button id="below-1">Resolve</button><button id="below-2">Reply</button><button id="below-3">Delete</button></div>
                </main>`;
              },
              { css, theme, html, profile, contained },
            );
            break;
          } catch (e) {
            if (attempt >= 5 || !/Execution context was destroyed|navigation/i.test(String(e))) throw e;
          }
        }
        const covered = await page.evaluate(() =>
          [...document.querySelectorAll('button')]
            .filter((b) => {
              b.scrollIntoView({ block: 'center' });
              const r = b.getBoundingClientRect();
              const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
              return !(hit === b || b.contains(hit));
            })
            .map((b) => b.id),
        );
        console.log(`${theme}/${profile}/${name}/${contained ? 'contained' : 'control'}: covered=${JSON.stringify(covered)}`);
        if (contained) assert.deepEqual(covered, [], `${profile} ${name}: a control is covered although the box contains its paint`);
        else assert(covered.length > 0, `${profile} ${name}: the control run covered nothing, so this check would prove nothing`);
        await page.close();
      }
    }
  }

  // A wide table scrolls inside the box: its own scroll width exceeds its width, and the page does not widen.
  {
    const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
    await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Authored table</title>' }));
    for (let attempt = 0; ; attempt++) {
      try {
        await page.goto(new URL('/__blank', origin).href);
        await page.evaluate(async (css) => {
          const style = document.createElement('style');
          style.textContent = css;
          document.head.append(style);
          const { sanitizeChatHtml } = await import('/src/lib/markdown/authored-html.ts');
          const cells = Array.from({ length: 12 }, (_, i) => `<td>${'wide-cell-' + i + '-'.repeat(1) + 'x'.repeat(40)}</td>`).join('');
          document.body.innerHTML = `<main style="margin:40px;width:600px"><div class="authored-html prose prose-sm max-w-none" id="msg">${sanitizeChatHtml(`<table><tbody><tr>${cells}</tr></tbody></table>`)}</div></main>`;
        }, css);
        break;
      } catch (e) {
        if (attempt >= 5 || !/Execution context was destroyed|navigation/i.test(String(e))) throw e;
      }
    }
    const m = await page.evaluate(() => {
      const t = document.querySelector('#msg table');
      const box = document.querySelector('#msg').getBoundingClientRect();
      return { scrolls: t.scrollWidth > t.clientWidth, overflowX: getComputedStyle(t).overflowX, within: t.getBoundingClientRect().right <= box.right + 1, page: document.documentElement.scrollWidth };
    });
    console.log(`wide table: ${JSON.stringify(m)}`);
    assert(m.scrolls && m.overflowX === 'auto', 'a wide table must be a scroller inside the box');
    assert(m.within && m.page <= 1000, 'a wide table must stay inside the box and not widen the page');
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
