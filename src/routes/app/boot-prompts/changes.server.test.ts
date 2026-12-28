/**
 * portal#3730: what the page's load asks the server for the "changed" column, and the read-only `parts` action. The load asks only about the
 * prompts the person can act on, by node id; a server without the field costs one rejected probe and no column; a failed read never fails
 * the page. The action trusts nothing the browser sends: the id is a question the server answers or does not.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const listed = vi.hoisted(() => ({ rows: [] as unknown[] }));
vi.mock('$lib/server/boot-bulk', async (orig) => ({
  ...(await orig<typeof import('$lib/server/boot-bulk')>()),
  listBulkRows: vi.fn(async () => ({ rows: listed.rows, complete: true })),
  readSignedNodes: vi.fn(async () => new Map()),
}));
vi.mock('$lib/server/signing-capability', () => ({ deploymentOffersSigning: async () => false }));

interface Call { op: string; vars: Record<string, unknown> }
let calls: Call[];
let changesAnswer: (refs: string[]) => unknown;
let meFails = false;
const gqlError = (code: string, message: string) => Object.assign(new Error(message), { response: { errors: [{ message, extensions: { code } }] } });
vi.mock('$lib/server/api', () => ({
  gqlClient: () => ({
    request: async (doc: string, vars: Record<string, unknown> = {}) => {
      const op = /(?:query|mutation)\s+(\w+)/.exec(doc)?.[1] ?? '';
      calls.push({ op, vars });
      if (meFails) throw new Error('server down');
      if (op === 'BulkRowChanges' || op === 'BulkPartChanges') {
        const r = changesAnswer(vars.nodeRefs as string[]);
        if (r instanceof Error) throw r;
        return { compiledPromptPartChanges: r };
      }
      if (op === 'BulkPartNodes') return { nodeBatch: { nodes: [] } };
      if (/organizations/.test(doc)) return { organizations: { total: 0, items: [] } };
      return { me: { id: 'u1' } };
    },
  }),
}));

const row = (id: string, leftOut: string | null = null) => ({
  key: `agent:${id}`, kind: 'agent', agent: { id, urn: null, name: `Agent ${id}` }, app: null, worker: null, pointer: `n${id}`, serve: null, leftOut,
  compiled: { id: `n${id}`, urn: null, loc: 'boot:compiled', revision: 1, approval: 'approved', approvedRevision: 1 },
});
const changeCalls = () => calls.filter((c) => c.op === 'BulkRowChanges');
const load = async () => ((await import('./+page.server')).load as any)({ locals: { token: 't' } });
const parts = async (nodeId: string | null, token: string | null = 't') => {
  const fd = new FormData();
  if (nodeId !== null) fd.append('nodeId', nodeId);
  return ((await import('./+page.server')).actions.parts as any)({ request: { formData: async () => fd }, locals: { token } });
};

beforeEach(() => {
  calls = [];
  meFails = false;
  listed.rows = [row('a'), row('b'), row('c', 'pointer-elsewhere')];
  changesAnswer = (refs) => refs.map((id) => ({ nodeId: id, change: id === 'na' ? 'CHANGED' : 'UNCHANGED' }));
});

describe('load', () => {
  it('asks about the prompts the person can act on, by node id, and hands the answers to the page', async () => {
    const d = await load();
    expect(changeCalls().map((c) => c.vars.nodeRefs)).toEqual([['na', 'nb']]);
    expect(d).toMatchObject({ changesServed: true, changes: { na: 'changed', nb: 'unchanged' } });
    expect(d.changes).not.toHaveProperty('nc');
  });

  it('a prompt the server said nothing about has no entry, so the page shows it blank', async () => {
    changesAnswer = (refs) => refs.filter((id) => id === 'na').map((id) => ({ nodeId: id, change: 'UNKNOWN' }));
    const d = await load();
    expect(d.changes).toEqual({ na: 'unknown' });
  });

  it('a server without the field: one rejected probe, no column, and the page still loads', async () => {
    changesAnswer = () => gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "compiledPromptPartChanges" on type "Query".');
    const d = await load();
    expect(changeCalls()).toHaveLength(1);
    expect(d).toMatchObject({ changesServed: false, changes: {} });
    expect(d.rows).toHaveLength(3);
  });

  it('a failed read does not fail the page: the prompts show unknown, never unchanged', async () => {
    changesAnswer = () => new Error('down');
    const d = await load();
    expect(d.changesServed).toBe(true);
    expect(d.changes).toEqual({ na: 'unknown', nb: 'unknown' });
  });

  it('asks nothing when there is nothing to act on', async () => {
    listed.rows = [row('c', 'pointer-elsewhere')];
    const d = await load();
    expect(changeCalls()).toHaveLength(0);
    expect(d.changesServed).toBe(false);
  });
});

describe('the parts action', () => {
  const entry = (refs: string[]) => [{ nodeId: refs[0], revNo: 4, change: 'CHANGED', parts: [{ order: 0, parent: null, kind: 'source', nodeId: 'p0', revNo: 2, change: 'CHANGED' }] }];

  it('asks the server about the one id it was given, and returns the parts', async () => {
    changesAnswer = entry;
    const r = await parts('na');
    expect(calls.filter((c) => c.op === 'BulkPartChanges').map((c) => c.vars)).toEqual([{ nodeRefs: ['na'] }]);
    expect(r).toMatchObject({ parts: { state: 'parts', nodeId: 'na', change: 'changed' } });
  });

  it('passes the id through exactly as given: it is an opaque id, not text to tidy', async () => {
    changesAnswer = entry;
    await parts('AbC-12_Xy');
    expect(calls.find((c) => c.op === 'BulkPartChanges')!.vars).toEqual({ nodeRefs: ['AbC-12_Xy'] });
  });

  it('an id the server has no entry for is "none", the same answer whether it is forged, unreadable or has no compile record', async () => {
    changesAnswer = () => [];
    expect(await parts('forged-or-unreadable')).toEqual({ parts: { state: 'none', nodeId: 'forged-or-unreadable' } });
    expect(await parts('na')).toEqual({ parts: { state: 'none', nodeId: 'na' } });
  });

  it('signed out is 401 and asks nothing; an unreachable server is 503', async () => {
    expect(await parts('na', null)).toMatchObject({ status: 401 });
    expect(calls).toEqual([]);
    meFails = true;
    expect(await parts('na')).toMatchObject({ status: 503 });
  });

  it('no id, or an absurd one, is a stale form and asks nothing', async () => {
    expect(await parts(null)).toMatchObject({ status: 400 });
    expect(await parts('')).toMatchObject({ status: 400 });
    expect(await parts('x'.repeat(201))).toMatchObject({ status: 400 });
    expect(calls.filter((c) => c.op === 'BulkPartChanges')).toEqual([]);
  });

  it('a server without the field says so, not that the prompt has no parts', async () => {
    changesAnswer = () => gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "compiledPromptPartChanges"');
    expect(await parts('na')).toMatchObject({ status: 404 });
  });

  it('too large and failed are told apart', async () => {
    changesAnswer = () => gqlError('BOOT_PROMPT_CHANGES_LIST_TOO_LARGE', 'too large');
    expect(await parts('na')).toEqual({ parts: { state: 'too-large', nodeId: 'na' } });
    changesAnswer = () => new Error('down');
    expect(await parts('na')).toEqual({ parts: { state: 'failed', nodeId: 'na' } });
  });
});
