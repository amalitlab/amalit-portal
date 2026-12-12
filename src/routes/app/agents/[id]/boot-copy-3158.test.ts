/** portal#3158 pin 7: the Agent route carries no sentence that turns approval into serving. */
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));
const files = [
  ...readdirSync(here).filter((f) => /\.(svelte|ts)$/.test(f) && !/\.test\.ts$|fixture/.test(f)).map((f) => here + f),
  // The refused-compile line the Agent action shows lives here.
  fileURLToPath(new URL('../../../../lib/boot-compile.ts', import.meta.url)),
];

describe('portal#3158 copy pin', () => {
  it('reads the files that hold the Boot prompt copy', () => {
    for (const name of ['BootPromptSource.svelte', 'StartBootSource.svelte', '+page.server.ts', 'boot-compile.ts']) {
      expect(files.some((f) => f.endsWith(name)), name).toBe(true);
    }
  });
  it.each(files)('%s', (file) => {
    expect(readFileSync(file, 'utf8')).not.toMatch(/ready to serve|still get revision|are (not )?served/i);
  });
});
