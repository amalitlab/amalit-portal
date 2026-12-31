/**
 * portal#3753: `extractGqlError` redirects on the server, and a server render of a component must never reach that.
 * No Svelte component reads the helper itself; the modules it reads through run from event handlers (the ticker,
 * register, channel, secret and stop panels), which is the browser. A component that began calling the helper while
 * rendering would fail here and need the text-only path.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

function svelteFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? svelteFiles(path) : path.endsWith('.svelte') ? [path] : [];
  });
}

it('no .svelte file calls extractGqlError', () => {
  const offenders = svelteFiles('src').filter((f) => /\bextractGqlError\s*\(/.test(readFileSync(f, 'utf8')));
  expect(offenders).toEqual([]);
});
