import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The product is called Amalit (#3539). This fails when the capitalised word
// "Hadron" is added to a file under src/ or static/. Images, test files, test
// support and generated GraphQL code are not scanned, and lower-case or joined
// forms (hadronmemory.com, HadronClient) do not count. Comments do count, so it
// needs no parser to tell visible text from the rest.

const root = fileURLToPath(new URL('../../', import.meta.url));

/** Uses of the old name that wait on another repo, counted per file. Lower or
 *  delete an entry when the wait ends; do not add one for new portal copy. */
const ALLOWED: Record<string, number> = {
  'src/lib/assets/config.sample.yml': 4,
  'src/lib/assets/hadron-instructions.md': 5,
  'src/lib/assets/skill-get-started.md': 3,
  'src/lib/assets/skill-search.md': 2,
  'src/lib/skill-bundle.ts': 2,
  'src/routes/app/apps/[appId]/+page.svelte': 8,
  'src/routes/app/github/install/callback/+page.server.ts': 1,
  'src/routes/app/orgs/[id]/integrations/+page.svelte': 5,
  'src/routes/app/u/[urn]/+page.server.ts': 1
};

const SKIPPED_DIRS = ['src/lib/gql', 'src/lib/test'];
// Everything else is read as text, so a new file type is scanned by default.
const BINARY_FILE = /\.(png|ico)$/;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]s$/;

function countOldName(text: string): number {
  return text.match(/\bHadron\b/g)?.length ?? 0;
}

function shippedFiles(dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    if (entry.isDirectory()) return SKIPPED_DIRS.includes(path) ? [] : shippedFiles(path);
    return BINARY_FILE.test(entry.name) || TEST_FILE.test(entry.name) ? [] : [path];
  });
}

describe('the old product name', () => {
  it('is counted as a whole word only', () => {
    expect(countOldName('Hadron and "Hadron".')).toBe(2);
    expect(countOldName('hadronmemory.com, .hadron/, HadronClient, Amalit')).toBe(0);
  });

  it('appears only where it is still waiting on another repo', () => {
    const files = [...shippedFiles('src'), ...shippedFiles('static')];
    expect(files).toContain('src/routes/+page.svelte');
    const found = Object.fromEntries(
      files
        .map((file) => [file, countOldName(readFileSync(join(root, file), 'utf8'))] as const)
        .filter(([, count]) => count > 0)
    );
    expect(found, 'The product is called Amalit. Rename a new "Hadron", or lower the count of one that is gone.').toEqual(ALLOWED);
  });
});
