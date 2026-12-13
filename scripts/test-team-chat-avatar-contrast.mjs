// portal#3155: the avatar initial must clear 4.5:1 as PAINTED, at rest and under
// real hover, in both themes. Real component + compiled CSS in Chromium; the
// ratio is read from screenshot pixels, so the cascade and filters are included.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { createServer } from 'vite';
import { chromium } from 'playwright';

const linear = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4);
const luminance = ([r, g, b]) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } });
let browser;
try {
  await server.listen();
  const origin = server.resolvedUrls.local[0];
  const cssResponse = await fetch(new URL('src/app.css?direct', origin));
  assert(cssResponse.ok, `CSS request failed: ${cssResponse.status}`);
  const css = await cssResponse.text();
  browser = await chromium.launch({ headless: true });
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 900, height: 2600 } });
    await page.route('**/__blank', (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Team chat avatars</title>' }));
    let fills;
    for (let attempt = 0; ; attempt++) {
      try {
        await page.goto(new URL('/__blank', origin).href);
        fills = await page.evaluate(async ({ css, theme }) => {
          document.documentElement.classList.toggle('dark', theme === 'dark');
          document.documentElement.style.background = document.body.style.background = theme === 'dark' ? '#09090b' : '#fafafa';
          document.body.innerHTML = '<main id="fixture" style="margin:20px;width:800px"></main>';
          const style = document.createElement('style');
          style.textContent = css;
          document.head.append(style);
          const { mountTeamChatAvatars } = await import('/src/lib/test/fixtures/team-chat-avatars-harness.ts');
          return mountTeamChatAvatars(document.getElementById('fixture'));
        }, { css, theme });
        break;
      } catch (e) {
        if (attempt >= 5 || !/Execution context was destroyed|navigation/i.test(String(e))) throw e;
      }
    }
    assert.equal(fills.length, 6, 'the fixture must reach all six fills');
    const rows = page.locator('div.group.flex.gap-3');
    await rows.first().waitFor();
    assert.equal(await rows.count(), 12);

    // The fill just inside the circle's top edge, and the brightest pixel of the initial.
    const paint = async (avatar) => {
      const png = (await avatar.screenshot()).toString('base64');
      return page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const fill = [...context.getImageData(16, 4, 1, 1).data].slice(0, 3);
        const centre = context.getImageData(8, 8, 16, 16).data;
        let glyph = fill;
        for (let k = 0; k < centre.length; k += 4) {
          if (centre[k] + centre[k + 1] + centre[k + 2] > glyph[0] + glyph[1] + glyph[2]) glyph = [centre[k], centre[k + 1], centre[k + 2]];
        }
        return { fill, glyph };
      }, png);
    };

    // What each form actually painted: the class it rendered and its resting pixel.
    const painted = { linked: [], unlinked: [] };
    for (let i = 0; i < 12; i++) {
      const avatar = rows.nth(i).locator(':scope > :first-child');
      const { linked, name } = await avatar.evaluate((e) => ({ linked: e.tagName === 'A', name: e.className.match(/bg-\S+/)?.[0] }));
      await page.mouse.move(0, 0);
      const rest = await paint(avatar);
      painted[linked ? 'linked' : 'unlinked'].push({ name, pixel: rest.fill.join() });
      await avatar.hover();
      const hover = await paint(avatar);
      // A link whose paint never changes was not measured under hover at all.
      if (linked) assert.notDeepEqual(hover.fill, rest.fill, `${theme} ${name}: hover did not apply`);
      for (const [state, pixels] of [['rest', rest], ['hover', hover]]) {
        const ratio = contrast(pixels.glyph, pixels.fill);
        const where = `${theme} ${linked ? 'linked' : 'unlinked'} ${name} ${state}: ${ratio.toFixed(2)}:1 ${JSON.stringify(pixels)}`;
        console.log(where);
        assert(ratio >= 4.5, `below 4.5:1: ${where}`);
      }
    }
    for (const [form, avatars] of Object.entries(painted)) {
      assert.deepEqual(avatars.map((a) => a.name).sort(), fills, `${theme} ${form}: every fill, once`);
      assert.equal(new Set(avatars.map((a) => a.pixel)).size, 6, `${theme} ${form}: six different painted fills`);
    }
    if (process.env.CHAT_AVATAR_SHOTS) {
      await mkdir(process.env.CHAT_AVATAR_SHOTS, { recursive: true });
      await page.screenshot({ path: `${process.env.CHAT_AVATAR_SHOTS}/${theme}.png` });
    }
    await page.close();
  }
} finally {
  await browser?.close();
  await server.close();
}
