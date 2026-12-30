// portal#3749: the rename and retire texts say what the server does since amalit-server#8884 — a name is held only
// while its Worker is live, a rename re-mints the slug and URN, and the old URN resolves to nothing. This reads the
// source of every file that words it, so a phrase from the old rule coming back fails here rather than in front of a person.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const FILES = [
  'src/routes/app/workers/[id]/RenameWorker.svelte',
  'src/routes/app/workers/[id]/RenameWorkerDialog.svelte',
  'src/routes/app/workers/[id]/+page.svelte',
  'src/routes/app/workers/[id]/+page.server.ts',
  'src/routes/app/apps/[appId]/+page.svelte',
  'src/routes/app/apps/[appId]/+page.server.ts',
  'src/lib/workers/rename-worker.ts',
  'src/lib/workers/worker-label.ts',
];
const read = (p: string) => readFileSync(p, 'utf8');

// Each phrase is one the old rule used. `stay as they are` is checked only next to the URN or slug, since other
// texts (the agent change) say it of other things and are right.
const OLD: Array<[string, RegExp]> = [
  ['URN and slug stay as they are', /(URN|slug)[^.\n]{0,40}stay as they are/i],
  ['name stays reserved', /name stays? reserved/i],
  ['reserved permanently / forever', /reserved\s+(in this App\s+)?(permanently|forever)/i],
  ['reserved for it permanently', /reserved for (it|this worker)( permanently)?/i],
  ['never frees', /never frees/i],
  ['holds its name forever', /(holds|keeps) its\s+name\s+forever/i],
  ['reserves the name forever', /reserves the name\s+forever/i],
  ['including for retired workers', /including for retired workers/i],
];

describe('portal#3749: worker rename and retire wording', () => {
  for (const file of FILES) {
    it.each(OLD)(`${file} does not say "%s"`, (_label, re) => {
      expect(read(file)).not.toMatch(re);
    });
  }

  const must: Array<[string, string]> = [
    ['src/routes/app/workers/[id]/RenameWorker.svelte', 'A new name gives this worker a new slug and URN, and the old URN stops resolving.'],
    ['src/routes/app/workers/[id]/RenameWorkerDialog.svelte', 'The slug and URN change with the name, and the old URN no longer resolves.'],
    ['src/routes/app/workers/[id]/+page.svelte', 'its name becomes free for another worker in this App'],
    ['src/routes/app/workers/[id]/+page.svelte', 'cast under a name that is unique among the App’s live workers.'],
    ['src/routes/app/workers/[id]/+page.svelte', 'Its name is free for another worker, its URN still resolves'],
    ['src/routes/app/workers/[id]/+page.server.ts', 'Worker retired. Its name is free again.'],
    ['src/routes/app/apps/[appId]/+page.svelte', 'its name becomes free for another worker in this App:'],
    ['src/routes/app/apps/[appId]/+page.svelte', 'retiring a worker frees its name'],
    ['src/routes/app/apps/[appId]/+page.server.ts', 'Worker retired. Its name is free again.'],
    ['src/routes/app/apps/[appId]/+page.server.ts', 'That name is already taken by a live worker in this App'],
    ['src/lib/workers/rename-worker.ts', 'That name is already taken by a live worker in this App. Pick another.'],
  ];
  it.each(must)('%s says "%s"', (file, text) => {
    expect(read(file)).toContain(text);
  });
});
