// portal#3114: failure controls for the install grant report layout check, loaded from outside with
// `node --import`, so the script under test carries no test hook. `REPORT_CONTROL` picks one:
// `navigate-open` reloads the page under the open with no Vite message, as CI's main failures did; `vite-reload-open` sends a real Vite full reload while the first leg's fixture is still opening (portal#3582: the
// check must survive it); `vite-reload` sends one under the first assertion, after the open (it must be named);
// `page-overflow` widens the page under the first leg, a genuine layout break.
import { register } from 'node:module';
import { chromium } from 'playwright';

// The script's `createServer` is wrapped so the control can reach the server it starts.
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    const found = await next(specifier, context);
    if (specifier !== 'vite' || !context.parentURL?.endsWith('/test-install-grant-report-layout.mjs')) return found;
    const real = JSON.stringify(found.url);
    const source = 'import * as vite from ' + real + '; export * from ' + real + ';' +
      'export async function createServer(...args) { return (globalThis.controlledViteServer = await vite.createServer(...args)); }';
    return { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true };
  }
`)}`);

const control = process.env.REPORT_CONTROL;
let fired = false;
const launch = chromium.launch;
chromium.launch = async function (...args) {
  const browser = await launch.apply(this, args);
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...options) => {
    const page = await newPage(...options);
    const connected = new Promise((resolve) => page.on('console', (m) => { if (m.text().includes('[vite] connected')) resolve(); }));
    const evaluate = page.evaluate.bind(page);
    page.evaluate = async (fn, arg) => {
      const result = await evaluate(fn, arg);
      // `vite-reload` fires on the first evaluate after the mount (an assertion); every other control on the mount itself.
      // The controls fire once the mount evaluate has returned, so they exercise the retry, not a reload that lands
      // inside that very evaluate: `test-vite-reload-survival.mjs` covers that on a real page.
      const fireOn = control === 'vite-reload' ? 'assertion' : 'mount';
      const isMount = String(fn).includes('mountReport');
      if (fired || (isMount ? 'mount' : 'assertion') !== fireOn) return result;
      fired = true;
      console.log(`CONTROL ACTIVE: ${control}`);
      if (control === 'page-overflow') await page.addStyleTag({ content: 'body { min-width: 3000px }' });
      if (control === 'navigate-open') {
        // The evaluate fails as soon as the page navigates, before `reload()` returns: catch it now, throw it after.
        const pending = evaluate(() => new Promise(() => {})).then(() => undefined, (error) => error);
        await page.reload();
        throw await pending;
      }
      if (control === 'vite-reload' || control === 'vite-reload-open') {
        await connected;
        const pending = evaluate(() => new Promise(() => {}));
        globalThis.controlledViteServer.environments.client.hot.send({ type: 'full-reload', path: '*' });
        await pending;
      }
      return result;
    };
    return page;
  };
  return browser;
};
