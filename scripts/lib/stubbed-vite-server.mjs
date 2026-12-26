// The Vite dev server the Chromium checks (test-grants-filters, test-no-js-dark) render pages with: the real app source,
// with SvelteKit's `$app/*` and `$env/*` modules swapped for the stubs in src/lib/test/stubs. Listening on a free port.
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const STUBS = {
  '$app/stores': '/src/lib/test/stubs/app-stores.ts',
  '$app/navigation': '/src/lib/test/stubs/app-navigation.ts',
  '$app/state': '/src/lib/test/stubs/app-state.ts',
  '$app/forms': '/src/lib/test/stubs/app-forms-browser.ts',
  '$app/environment': '/src/lib/test/stubs/app-environment.ts',
  '$env/dynamic/public': '/src/lib/test/stubs/env-dynamic-public.ts',
};

/** Starts the stubbed server; returns `{ server, origin }`. The caller closes `server`. */
export async function startStubbedServer() {
  const server = await createServer({
    server: { host: '127.0.0.1', port: 0 },
    optimizeDeps: { exclude: ['sveltekit-superforms'] },
    resolve: { alias: [{ find: /^\$app\/forms$/, replacement: fileURLToPath(new URL('../../src/lib/test/stubs/app-forms-browser.ts', import.meta.url)) }] },
    plugins: [{
      name: 'stub-app-modules',
      enforce: 'pre',
      transform(code) {
        // Page source uses double quotes (prettier) as well as single; both forms are rewritten.
        if (!/from ['"]\$(app|env)\//.test(code)) return null;
        let out = code;
        for (const [mod, stub] of Object.entries(STUBS)) out = out.replaceAll(`from '${mod}'`, `from '${stub}'`).replaceAll(`from "${mod}"`, `from '${stub}'`);
        return out;
      },
    }],
  });
  await server.listen();
  const origin = server.resolvedUrls.local[0].replace(/\/$/, '');
  return { server, origin };
}
