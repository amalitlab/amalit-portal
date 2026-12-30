// portal#3749: the rename and retire texts say what the server does since amalit-server#8884 — a name is held only
// while its Worker is live, a rename re-mints the slug and URN (the old URN resolves to nothing), and retiring frees a
// name. A STOPGAP: this reads the source of the files that word it, so a phrase from the old rule coming back fails
// here and not in front of a person. It catches the old phrases it lists, not a paraphrase; the user-visible
// sentences themselves are pinned by the component and action tests next to it. Paths come from this file's
// location, so the run directory does not matter.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../../../', import.meta.url));
const read = (p: string) => readFileSync(ROOT + p, 'utf8');

const FILES = [
  'src/routes/app/workers/[id]/RenameWorker.svelte',
  'src/routes/app/workers/[id]/RenameWorkerDialog.svelte',
  'src/routes/app/workers/[id]/+page.svelte',
  'src/routes/app/workers/[id]/+page.server.ts',
  'src/routes/app/apps/[appId]/+page.svelte',
  'src/routes/app/apps/[appId]/+page.server.ts',
  'src/lib/workers/rename-worker.ts',
  'src/lib/workers/worker-label.ts',
  'src/routes/app/apps/[appId]/schema.ts',
  'src/lib/components/WorkerBadge.svelte',
  'src/lib/server/queries.ts',
];

// `stay as they are` is checked only next to the URN or slug: other texts (the agent change) say it of other things.
const OLD: RegExp[] = [
  /(URN|slug)[^.\n]{0,40}stay as they are/i,
  /name stays? reserved/i,
  /reserved\s+(in this App\s+)?(permanently|forever)/i,
  /reserved for (it|this worker)( permanently)?/i,
  /never frees/i,
  /(holds|keeps) its\s+name\s+forever/i,
  /reserves the name\s+forever/i,
  /including for retired workers/i,
  /(keeps?|reserves?) (its|the) name( reserved)?\s+forever/i,
  /name reserved forever/i,
];

describe('portal#3749: worker rename and retire wording', () => {
  it.each(FILES)('%s carries none of the old rule\'s phrases', (file) => {
    const text = read(file);
    expect(OLD.filter((re) => re.test(text)).map(String)).toEqual([]);
  });

  // Only the sentences no other test pins: the confirmations, the notice, the intro and the cast help.
  const must: Array<[string, string]> = [
    ['src/routes/app/workers/[id]/RenameWorker.svelte', 'the old URN stops resolving'],
    ['src/routes/app/workers/[id]/+page.svelte', 'its name becomes free for another worker in this App'],
    ['src/routes/app/workers/[id]/+page.svelte', 'unique among the App’s live workers'],
    ['src/routes/app/workers/[id]/+page.svelte', 'its URN still resolves'],
    ['src/routes/app/apps/[appId]/+page.svelte', 'There is no undo. Its work history stays, and its name becomes free'],
    ['src/routes/app/apps/[appId]/+page.svelte', 'retiring a worker frees its name'],
  ];
  it.each(must)('%s says "%s"', (file, text) => {
    expect(read(file)).toContain(text);
  });
});
