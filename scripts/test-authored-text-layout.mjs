// Authored text is shown inside the portal's own CSS: the real sanitizer profiles, the compiled app.css and the
// `prose` rules, in real Chromium. Whatever the sanitizer keeps, nothing inside an `authored-html` box may paint
// outside it and take a click meant for a control beside it. jsdom has no layout, so only this can see it.
//
// Each payload is first run WITHOUT the class (a control that must cover something, or the check proves nothing),
// then with it (nothing may be covered).
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { watchViteReloads } from './lib/vite-reload-guard.mjs';

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
// portal#2818: watched from before the first request, so no reload goes unseen.
const reloads = watchViteReloads(server);
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const cssUrl = new URL('src/app.css?direct', origin);
  const cssResponse = await fetch(cssUrl);
  assert(cssResponse.ok, `CSS request failed: ${cssResponse.status} ${cssUrl}`);
  const css = await cssResponse.text();
  browser = await chromium.launch({ headless: true });

  // portal#3596: one leg opens its page through `openFixture`, so a Vite re-optimisation that reloads the page while it is
  // set up is dropped and opened again, and only a navigation or reload is repeated: a real import error is thrown as it is.
  // `build` runs in the page, after the CSS and the real helpers are in place.
  const openLeg = (label, viewport, build, args) =>
    reloads.openFixture(
      async () => {
        const page = await browser.newPage({ viewport });
        try {
          await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Authored text</title>' }));
          await page.goto(new URL('/__blank', origin).href);
          await page.evaluate(
            async ({ css, args, build }) => {
              const style = document.createElement('style');
              style.textContent = css;
              document.head.append(style);
              const helpers = await import('/src/lib/markdown/authored-html.ts');
              // eslint-disable-next-line no-new-func
              new Function('helpers', 'args', build)(helpers, args);
            },
            { css, args, build },
          );
          return page;
        } catch (e) {
          await page.close().catch(() => {});
          throw e;
        }
      },
      { label },
    );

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

  const COVER = `
    document.documentElement.classList.toggle('dark', args.theme === 'dark');
    const clean = args.profile === 'email' ? helpers.sanitizeEmailHtml(args.html) : helpers.sanitizeChatHtml(args.html);
    document.body.innerHTML = \`<main style="margin:40px;width:600px">
      <div style="display:flex;gap:8px"><button id="above-1">Above one</button><button id="above-2">Above two</button></div>
      <div class="\${args.contained ? 'authored-html ' : ''}prose prose-sm prose-zinc max-w-none dark:prose-invert" id="msg">\${clean}</div>
      <div style="display:flex;gap:8px"><button id="below-1">Resolve</button><button id="below-2">Reply</button><button id="below-3">Delete</button></div>
    </main>\`;`;

  for (const theme of ['light', 'dark']) {
    for (const [profile, name, html] of PAYLOADS) {
      for (const contained of [false, true]) {
        const label = `${theme}/${profile}/${name}/${contained ? 'contained' : 'control'}`;
        const mark = reloads.mark();
        const page = await openLeg(label, { width: 1000, height: 900 }, COVER, { theme, html, profile, contained });
        let failure;
        try {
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
          console.log(`${label}: covered=${JSON.stringify(covered)}`);
          if (contained) assert.deepEqual(covered, [], `${profile} ${name}: a control is covered although the box contains its paint`);
          else assert(covered.length > 0, `${profile} ${name}: the control run covered nothing, so this check would prove nothing`);
        } catch (e) {
          failure = e;
        } finally {
          await page.close();
        }
        const explained = reloads.explain(mark, label, failure);
        if (explained) throw explained;
      }
    }
  }

  // A wide table scrolls inside the box: its own scroll width exceeds its width, and the page does not widen.
  // At a phone's width too, where the box itself is narrower than the table's smallest column set.
  const TABLE = `
    const cells = Array.from({ length: 12 }, (_, i) => \`<td>\${'wide-cell-' + i + '-' + 'x'.repeat(40)}</td>\`).join('');
    document.body.innerHTML = \`<main style="margin:0 40px;width:min(600px, calc(100vw - 80px))"><div class="authored-html prose prose-sm max-w-none" id="msg">\${helpers.sanitizeChatHtml(\`<table><tbody><tr>\${cells}</tr></tbody></table>\`)}</div></main>\`;`;
  for (const width of [1000, 390]) {
    const label = `wide table at ${width}px`;
    const mark = reloads.mark();
    const page = await openLeg(label, { width, height: 900 }, TABLE, {});
    let failure;
    try {
      const m = await page.evaluate(() => {
        const t = document.querySelector('#msg table');
        const box = document.querySelector('#msg').getBoundingClientRect();
        return { scrolls: t.scrollWidth > t.clientWidth, overflowX: getComputedStyle(t).overflowX, within: t.getBoundingClientRect().right <= box.right + 1, page: document.documentElement.scrollWidth };
      });
      console.log(`${label}: ${JSON.stringify(m)}`);
      assert(m.scrolls && m.overflowX === 'auto', `${label}: a wide table must be a scroller inside the box`);
      assert(m.within && m.page <= width, `${label}: a wide table must stay inside the box and not widen the page (page ${m.page}px)`);
    } catch (e) {
      failure = e;
    } finally {
      await page.close();
    }
    const explained = reloads.explain(mark, label, failure);
    if (explained) throw explained;
  }
} finally {
  await browser?.close();
  await server.close();
}
