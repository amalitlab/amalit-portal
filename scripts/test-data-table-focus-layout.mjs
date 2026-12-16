// portal#3386: a control focused by Shift+Tab in a DataTable cell scrolled under the sticky
// header is brought into view, not left covered (WCAG 2.4.11), in pinned and unpinned columns.
// Real Chromium with the compiled app.css and a real key press: jsdom has no layout or scrolling.
// Synthetic data only. Setup: pnpm exec playwright install chromium. Run: pnpm test:data-table-focus-layout
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const frames = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 100)))));
const ROW = 12;

/** Scroll `target` so `covered` of its height is under the header, then focus the control after it. */
const arrange = ([target, next, covered]) => {
  const scroller = document.querySelector('[data-testid="data-table-scroller"]');
  const head = scroller.querySelector('thead th');
  const el = scroller.querySelector(`[data-focus="${target}"]`);
  scroller.scrollLeft = 0;
  scroller.scrollTop += el.getBoundingClientRect().top - head.getBoundingClientRect().bottom + el.getBoundingClientRect().height * covered;
  scroller.querySelector(`[data-focus="${next}"]`).focus({ preventScroll: true });
  const t = el.getBoundingClientRect(), h = head.getBoundingClientRect();
  return { coveredPx: h.bottom - t.top, height: t.height };
};
const measure = () => {
  const scroller = document.querySelector('[data-testid="data-table-scroller"]');
  const el = document.activeElement;
  const t = el.getBoundingClientRect(), h = scroller.querySelector('thead th').getBoundingClientRect(), s = scroller.getBoundingClientRect();
  const hit = document.elementFromPoint(t.left + t.width / 2, t.top + 1);
  return { focused: el.dataset.focus ?? el.tagName, top: t.top, bottom: t.bottom, headBottom: h.bottom, headHeight: h.height, boxBottom: s.bottom, hit: !!hit && el.contains(hit) };
};

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
const failures = [];
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const css = await (await fetch(new URL('src/app.css?direct', origin))).text();
  browser = await chromium.launch({ headless: true });
  for (const width of [390, 1280]) {
    for (const dark of [false, true]) {
      // `sortButtons` gives a taller header: the room left for focus has to follow the header.
      for (const sortButtons of [false, true]) {
        const page = await browser.newPage({ viewport: { width, height: 700 } });
        await page.route('**/__focus_fixture*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>focus</title>' }));
        await page.goto(new URL('/__focus_fixture', origin).href);
        await page.evaluate(({ css, dark }) => {
          document.head.innerHTML = '';
          document.body.innerHTML = `<style>${css}</style><main id="app" class="p-4"></main>`;
          document.documentElement.classList.toggle('dark', dark);
          document.body.className = 'bg-white dark:bg-zinc-950';
        }, { css, dark });
        await page.evaluate(async (props) => { const m = await import('/src/lib/test/fixtures/data-table-focus-harness.ts'); m.mountFocus(document.getElementById('app'), props); }, { stickyStartColumn: 'name', sortButtons });
        await page.locator('[data-focus="name-r0"]').waitFor();
        await frames(page);
        // Shift+Tab goes back through a row: ID → Name, then Name → the row above's ID.
        for (const [column, target, next] of [['pinned', `name-r${ROW}`, `id-r${ROW}`], ['unpinned', `id-r${ROW}`, `name-r${ROW + 1}`]]) {
          for (const covered of [1.5, 1, 0.5]) {
            const label = `${width} ${dark ? 'dark' : 'light'} ${sortButtons ? 'sort buttons' : 'plain header'} ${column} column, ${covered} under`;
            const before = await page.evaluate(arrange, [target, next, covered]);
            // Precondition: with nothing under the header the check below would pass on nothing.
            assert.ok(before.coveredPx > 1, `${label}: precondition: the target starts under the header (${JSON.stringify(before)})`);
            await page.keyboard.press('Shift+Tab');
            await frames(page);
            const got = await page.evaluate(measure);
            assert.equal(got.focused, target, `${label}: precondition: Shift+Tab reached the target`);
            if (got.top < got.headBottom - 0.5) failures.push(`${label}: focus is ${(got.headBottom - got.top).toFixed(1)}px under the header`);
            else if (!got.hit) failures.push(`${label}: the focused control is covered`);
            if (got.bottom > got.boxBottom + 0.5) failures.push(`${label}: the focused control is below the scroll area`);
            if (process.env.FOCUS_SHOTS && covered === 1 && !sortButtons) await page.screenshot({ path: `${process.env.FOCUS_SHOTS}/focus-${width}-${dark ? 'dark' : 'light'}-${column}.png` });
          }
        }
        // The header's own controls are in the padded band: focusing one must not move the table.
        // Real Tab through them, then `focus()` on each, from the same scrolled position.
        const scrollTop = () => page.evaluate(() => document.querySelector('[data-testid="data-table-scroller"]').scrollTop);
        const controls = await page.evaluate(() => {
          const scroller = document.querySelector('[data-testid="data-table-scroller"]');
          // Only what is shown: the pinned column has no resize handle on a phone.
          const found = [...scroller.querySelectorAll('thead :is(button, [tabindex="0"])')].filter((el) => el.checkVisibility());
          scroller.scrollLeft = 0;
          scroller.scrollTop = 500;
          found[0].focus({ preventScroll: true });
          return found.length;
        });
        const header = `${width} ${dark ? 'dark' : 'light'} ${sortButtons ? 'sort buttons' : 'plain header'}, in the header`;
        assert.ok(controls > 1, `${header}: precondition: the header has controls to tab through`);
        for (let i = 1; i < controls; i++) {
          await page.keyboard.press('Tab');
          await frames(page);
          assert.ok(await page.evaluate(() => !!document.activeElement.closest('thead')), `${header}: precondition: Tab ${i} stays in the header`);
          const got = await scrollTop();
          if (got !== 500) failures.push(`${header}: Tab ${i} moved the table from 500 to ${got}`);
        }
        for (let i = 0; i < controls; i++) {
          await page.evaluate((i) => {
            const scroller = document.querySelector('[data-testid="data-table-scroller"]');
            document.activeElement.blur();
            scroller.scrollLeft = 0;
            scroller.scrollTop = 500;
            [...scroller.querySelectorAll('thead :is(button, [tabindex="0"])')].filter((el) => el.checkVisibility())[i].focus();
          }, i);
          await frames(page);
          const got = await scrollTop();
          if (got !== 500) failures.push(`${header}: focus() on control ${i} moved the table from 500 to ${got}`);
        }
        await page.close();
      }
    }
  }

// portal#3399 (WCAG 2.4.11, horizontal): at phone width a control focused by keyboard in an unpinned cell
// is not left under the pinned column, at the start edge or at the end edge.
{
  for (const dark of [false, true]) {
    for (const [pin, key] of [['start', 'Shift+Tab'], ['end', 'Shift+Tab'], ['start', 'Tab'], ['end', 'Tab']]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
      await page.route('**/__focus_fixture*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>focus</title>' }));
      await page.goto(new URL('/__focus_fixture', origin).href);
      await page.evaluate(({ css, dark }) => {
        document.head.innerHTML = '';
        document.body.innerHTML = `<style>${css}</style><main id="app" class="p-4"></main>`;
        document.documentElement.classList.toggle('dark', dark);
        document.body.className = 'bg-white dark:bg-zinc-950';
      }, { css, dark });
      const props = pin === 'start' ? { stickyStartColumn: 'name', wide: true } : { stickyEndColumn: 'act', wide: true };
      await page.evaluate(async (props) => { const m = await import('/src/lib/test/fixtures/data-table-focus-harness.ts'); m.mountFocus(document.getElementById('app'), props); }, props);
      await page.locator('[data-focus="name-r0"]').waitFor();
      await frames(page);
      // Start pin: Shift+Tab from Extra reaches ID; end pin: from the button reaches Extra.
      // Forward Tab: from the pinned name to ID; from ID to Extra.
      const [target, next] = key === 'Tab' ? (pin === 'start' ? ['id-r5', 'name-r5'] : ['extra-r5', 'id-r5']) : (pin === 'start' ? ['id-r5', 'extra-r5'] : ['extra-r5', 'act-r5']);
      const label = `390 ${dark ? 'dark' : 'light'} ${pin}-pinned column, ${key}`;
      const before = await page.evaluate(([target, next, pin]) => {
        const scroller = document.querySelector('[data-testid="data-table-scroller"]');
        const el = scroller.querySelector(`[data-focus="${target}"]`);
        const pinned = scroller.querySelector(pin === 'start' ? '[data-focus="name-r5"]' : '[data-focus="act-r5"]').closest('td').getBoundingClientRect();
        // Put the target a third of the pinned column's width under it, then focus its neighbour without scrolling.
        const t0 = el.getBoundingClientRect();
        const wantLeft = pin === 'start' ? pinned.right - pinned.width / 3 : pinned.left - t0.width + pinned.width / 3;
        scroller.scrollLeft += t0.left - wantLeft;
        scroller.querySelector(`[data-focus="${next}"]`).focus({ preventScroll: true });
        const t = el.getBoundingClientRect(), p = scroller.querySelector(pin === 'start' ? '[data-focus="name-r5"]' : '[data-focus="act-r5"]').closest('td').getBoundingClientRect();
        return { overlap: pin === 'start' ? p.right - t.left : t.right - p.left };
      }, [target, next, pin]);
      assert.ok(before.overlap > 1, `${label}: precondition: the target starts under the pinned column (${JSON.stringify(before)})`);
      await page.keyboard.press(key);
      await frames(page);
      const got = await page.evaluate((pin) => {
        const scroller = document.querySelector('[data-testid="data-table-scroller"]');
        const el = document.activeElement;
        const t = el.getBoundingClientRect();
        const p = scroller.querySelector(pin === 'start' ? '[data-focus="name-r5"]' : '[data-focus="act-r5"]').closest('td').getBoundingClientRect();
        const hit = document.elementFromPoint(pin === 'start' ? t.left + 1 : t.right - 1, t.top + t.height / 2);
        return { focused: el.dataset.focus ?? el.tagName, covered: pin === 'start' ? p.right - t.left : t.right - p.left, hit: !!hit && el.contains(hit) };
      }, pin);
      assert.equal(got.focused, target, `${label}: precondition: ${key} reached the target`);
      if (got.covered > 0.5) failures.push(`${label}: the focused control is ${got.covered.toFixed(1)}px under the pinned column`);
      else if (!got.hit) failures.push(`${label}: the focused control is covered`);
      await page.close();
    }
  }
}

// portal#3399: a control inside the pinned cell itself is already in view, so focusing it must not move the table sideways.
for (const pin of ['start', 'end']) {
  const page = await browser.newPage({ viewport: { width: 390, height: 700 } });
  await page.route('**/__focus_fixture*', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>focus</title>' }));
  await page.goto(new URL('/__focus_fixture', origin).href);
  await page.evaluate(({ css }) => {
    document.head.innerHTML = '';
    document.body.innerHTML = `<style>${css}</style><main id="app" class="p-4"></main>`;
  }, { css });
  const props = pin === 'start' ? { stickyStartColumn: 'name', wide: true, sortButtons: true } : { stickyEndColumn: 'act', wide: true, sortButtons: true };
  await page.evaluate(async (props) => { const m = await import('/src/lib/test/fixtures/data-table-focus-harness.ts'); m.mountFocus(document.getElementById('app'), props); }, props);
  await page.locator('[data-focus="name-r0"]').waitFor();
  await frames(page);
  const [pinnedControl, next, key] = pin === 'start' ? ['name-r5', 'id-r5', 'Shift+Tab'] : ['act-r5', 'extra-r5', 'Tab'];
  const scrollLeft = await page.evaluate(([next]) => {
    const scroller = document.querySelector('[data-testid="data-table-scroller"]');
    scroller.scrollLeft = 120;
    scroller.querySelector(`[data-focus="${next}"]`).focus({ preventScroll: true });
    return scroller.scrollLeft;
  }, [pinnedControl === 'name-r5' ? next : next]);
  assert.ok(scrollLeft > 0, `390 ${pin}-pinned control: precondition: the table is scrolled sideways`);
  await page.keyboard.press(key);
  await frames(page);
  const after = await page.evaluate(() => ({ focused: document.activeElement.dataset.focus, left: document.querySelector('[data-testid="data-table-scroller"]').scrollLeft }));
  assert.equal(after.focused, pinnedControl, `390 ${pin}-pinned control: precondition: ${key} reached the pinned control`);
  if (after.left !== scrollLeft) failures.push(`390 ${pin}-pinned control: focusing it moved the table from ${scrollLeft} to ${after.left}`);
  // The pinned column's own header control, too.
  const headerMoved = await page.evaluate((pin) => {
    const scroller = document.querySelector('[data-testid="data-table-scroller"]');
    scroller.scrollLeft = 120;
    document.activeElement.blur();
    const ths = [...scroller.querySelectorAll('thead th')].filter((th) => th.checkVisibility());
    const th = pin === 'start' ? ths[0] : ths[ths.length - 1];
    const control = th.querySelector('button, [tabindex="0"]') ?? th;
    control.focus();
    return { before: 120, after: scroller.scrollLeft };
  }, pin);
  if (headerMoved.after !== headerMoved.before) failures.push(`390 ${pin}-pinned header: focusing its control moved the table from 120 to ${headerMoved.after}`);
  await page.close();
}
} finally { await browser?.close(); await server.close(); }
assert.deepEqual(failures, [], failures.join('\n'));
console.log('data table focus layout ok');
