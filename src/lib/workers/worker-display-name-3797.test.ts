/**
 * portal#3797 (amalit-server#8876, #8882): a Worker is shown by `displayName`, which is never null, because `name` is null for
 * the nameless Worker an install makes for an installed Agent; and a Worker's state note is linked by `stateNoteUrn`.
 * The portal's Worker selections are read against the served schema, so a field the server does not serve fails here.
 */
import { readFileSync } from 'node:fs';
import { buildSchema, parse, TypeInfo, validate, visit, visitWithTypeInfo } from 'graphql';
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import * as queries from '$lib/server/queries';
import * as appGrants from '$lib/server/app-grants';
import * as tickers from '$lib/server/tickers';
import * as bootBulk from '$lib/server/boot-bulk';
import WorkerProfile from '$lib/components/WorkerProfile.svelte';
import { orgWideWorkerLabel } from '$lib/workers/worker-label';
import { reportsToOf } from '$lib/worker-reports-to';

const schema = buildSchema(readFileSync('schema/schema.graphql', 'utf8'));
const documents = (): Array<[string, string]> =>
  [queries, appGrants, tickers, bootBulk].flatMap((m) =>
    Object.entries(m as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string' && /\b(query|mutation)\s+\w+/.test(e[1])),
  );

/** The selections of `field` under a parent of the named type, for every document that parses. */
function selections(type: string, field: string): string[] {
  const hit: string[] = [];
  for (const [name, body] of documents()) {
    const ti = new TypeInfo(schema);
    visit(parse(body), visitWithTypeInfo(ti, { Field(node) { if (ti.getParentType()?.name === type && node.name.value === field) hit.push(name); } }));
  }
  return hit;
}

describe('Worker selections (portal#3797)', () => {
  it('every document that selects Worker.name also selects displayName, and is valid against the served schema', () => {
    const named = new Set(selections('Worker', 'name'));
    const shown = new Set(selections('Worker', 'displayName'));
    expect(named.size).toBeGreaterThan(5);
    // An aliased `name: displayName` selects displayName and not name; those documents count as shown only.
    for (const doc of named) expect(shown.has(doc), `${doc} selects Worker.name without displayName`).toBe(true);
    for (const [name, body] of documents()) {
      const errors = validate(schema, parse(body)).filter((e) => !/Fragment .* is never used|Unknown fragment|is never used/.test(e.message));
      expect(errors.map((e) => `${name}: ${e.message}`)).toEqual([]);
    }
  });

  it('reads the state note as stateNoteUrn on the Worker fragment, and the main Agent on the App read', () => {
    expect(selections('Worker', 'stateNoteUrn').length).toBeGreaterThan(0);
    expect(selections('App', 'mainAgent')).toContain('APP_QUERY');
  });
});

describe('a nameless Worker (portal#3797)', () => {
  const nameless = { id: 'w-1', appId: 'a', agentId: 'g', name: null, displayName: 'ama:worker:acme.com:team:w-1', slug: 'w-1', urn: 'ama:worker:acme.com:team:w-1', role: 'engineer', retiredAt: null, memoryId: null, hasLiveSession: null };

  it('a profile shows the display name, not an empty heading', () => {
    const { body } = render(WorkerProfile, { props: { worker: nameless as never } });
    expect(body).toContain('<h1 class="text-2xl font-bold text-zinc-900 dark:text-white">ama:worker:acme.com:team:w-1</h1>');
  });

  it('an org-wide label is built from the display name', () => {
    expect(orgWideWorkerLabel({ displayName: 'ama:worker:acme.com:team:w-1', app: { urn: 'ama:app:acme.com:team' } })).toBe('team/ama:worker:acme.com:team:w-1');
  });

  it('who a worker reports to is named by the target’s display name', () => {
    const r = reportsToOf({ reportsToWorkerId: 'w-2', reportsTo: { id: 'w-2', name: null, displayName: 'ama:worker:acme.com:team:w-2' } });
    expect(r).toMatchObject({ kind: 'known', name: 'ama:worker:acme.com:team:w-2' });
  });
});
