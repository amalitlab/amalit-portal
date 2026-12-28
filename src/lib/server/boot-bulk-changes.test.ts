/**
 * portal#3730: the "changed since the last compile" read, against a fake server that answers `compiledPromptPartChanges` the way
 * amalit-server#9124 does. The acceptance cases are the tests: unknown stays unknown and is never unchanged; a prompt the server gave no
 * entry for has no value; ids go out (never URNs) in calls of at most 50; a too-large refusal is asked again in halves; and a server without
 * the field gets exactly one rejected probe, shows no column and is asked nothing more.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { BULK_PART_CHANGES, BULK_ROW_CHANGES, readPartsOf, readRowChanges } from './boot-bulk';

interface Call { op: string; vars: Record<string, unknown>; doc: string }
let calls: Call[];
/** What the fake answers for one call of `compiledPromptPartChanges`; the default says CHANGED for ids ending in "c", UNKNOWN for "u", UNCHANGED otherwise. */
let answer: (refs: string[], doc: string) => unknown;
let nodeBatch: (refs: string[]) => unknown;

const gqlError = (code: string, message = `server prose for ${code}`) =>
  Object.assign(new Error(message), { response: { errors: [{ message, extensions: { code } }] } });
const opOf = (doc: string) => /(?:query|mutation)\s+(\w+)/.exec(doc)?.[1] ?? '';
const client = {
  async request(doc: string, vars: Record<string, unknown> = {}): Promise<any> {
    calls.push({ op: opOf(doc), vars, doc });
    if (opOf(doc) === 'BulkPartNodes') return { nodeBatch: { nodes: nodeBatch(vars.refs as string[]) } };
    const r = answer(vars.nodeRefs as string[], doc);
    if (r instanceof Error) throw r;
    return { compiledPromptPartChanges: r };
  },
};
const byDefault = (refs: string[]) => refs.map((id) => ({ nodeId: id, change: id.endsWith('c') ? 'CHANGED' : id.endsWith('u') ? 'UNKNOWN' : 'UNCHANGED' }));
const changeCalls = () => calls.filter((c) => c.op === 'BulkRowChanges' || c.op === 'BulkPartChanges');

beforeEach(() => {
  calls = [];
  answer = byDefault;
  nodeBatch = () => [];
});

describe('readRowChanges: what each answer means', () => {
  it('maps the three answers, and unknown stays unknown', async () => {
    const r = await readRowChanges(client, ['n1c', 'n2', 'n3u']);
    expect(r.served).toBe(true);
    expect([...r.changes]).toEqual([['n1c', 'changed'], ['n2', 'unchanged'], ['n3u', 'unknown']]);
  });

  it('a prompt the server gave no entry for has no value: blank, never unchanged', async () => {
    answer = (refs) => byDefault(refs).filter((e) => e.nodeId !== 'n2');
    const r = await readRowChanges(client, ['n1', 'n2', 'n3']);
    expect(r.changes.has('n2')).toBe(false);
    expect([...r.changes.keys()]).toEqual(['n1', 'n3']);
  });

  it('a state the page does not know, or none, is unknown and never unchanged', async () => {
    answer = (refs) => [{ nodeId: refs[0], change: 'SOMETHING_NEW' }, { nodeId: refs[1] }, { nodeId: refs[2], change: null }];
    const r = await readRowChanges(client, ['a', 'b', 'c']);
    expect([...r.changes.values()]).toEqual(['unknown', 'unknown', 'unknown']);
  });

  it('an entry for an id this call did not ask about is ignored', async () => {
    answer = (refs) => [...byDefault(refs), { nodeId: 'stranger', change: 'UNCHANGED' }];
    const r = await readRowChanges(client, ['n1']);
    expect([...r.changes.keys()]).toEqual(['n1']);
  });

  it('two entries for one prompt keep the worse one', async () => {
    answer = (refs) => [{ nodeId: refs[0], change: 'UNCHANGED' }, { nodeId: refs[0], change: 'CHANGED' }, { nodeId: refs[1], change: 'CHANGED' }, { nodeId: refs[1], change: 'UNKNOWN' }];
    const r = await readRowChanges(client, ['a', 'b']);
    expect(r.changes.get('a')).toBe('changed');
    expect(r.changes.get('b')).toBe('changed');
  });
});

describe('readRowChanges: what goes out', () => {
  it('sends node ids as given, each once, and asks nothing for no prompts', async () => {
    await readRowChanges(client, ['n1', 'n2', 'n1', '']);
    expect(changeCalls().map((c) => c.vars.nodeRefs)).toEqual([['n1', 'n2']]);
    calls = [];
    expect(await readRowChanges(client, [])).toMatchObject({ served: false });
    expect(calls).toEqual([]);
  });

  it('puts the ids in variables, never in the document, and only ever reads', async () => {
    await readRowChanges(client, ['n1']);
    expect(BULK_ROW_CHANGES).not.toMatch(/mutation/i);
    expect(BULK_PART_CHANGES).not.toMatch(/mutation/i);
    expect(changeCalls()[0]!.doc).not.toContain('n1');
  });

  it('asks in calls of at most 50: 120 prompts are 50, 50 and 20', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `n${i}`);
    const r = await readRowChanges(client, ids);
    expect(changeCalls().map((c) => (c.vars.nodeRefs as string[]).length).sort((a, b) => b - a)).toEqual([50, 50, 20]);
    expect(r.changes.size).toBe(120);
    // The probe goes first and alone; the rest follow.
    expect(changeCalls()[0]!.vars.nodeRefs).toEqual(ids.slice(0, 50));
  });

  it('a call the server refuses as too large is asked again in halves, and every prompt still gets its answer', async () => {
    answer = (refs) => (refs.length > 10 ? gqlError('BOOT_PROMPT_CHANGES_LIST_TOO_LARGE') : byDefault(refs));
    const ids = Array.from({ length: 50 }, (_, i) => `n${i}`);
    const r = await readRowChanges(client, ids);
    expect(r.changes.size).toBe(50);
    expect(Math.max(...changeCalls().map((c) => (c.vars.nodeRefs as string[]).length))).toBe(50);
    expect(changeCalls().filter((c) => (c.vars.nodeRefs as string[]).length <= 10).length).toBeGreaterThan(0);
    expect([...r.changes.values()].every((v) => v === 'unchanged')).toBe(true);
  });

  it('one prompt that is too large even alone is unknown, and the others are answered', async () => {
    answer = (refs) => (refs.includes('huge') && refs.length >= 1 ? gqlError('BOOT_PROMPT_CHANGES_LIST_TOO_LARGE') : byDefault(refs));
    const r = await readRowChanges(client, ['n1', 'huge', 'n2', 'n3']);
    expect(r.changes.get('huge')).toBe('unknown');
    expect(['n1', 'n2', 'n3'].map((id) => r.changes.get(id))).toEqual(['unchanged', 'unchanged', 'unchanged']);
    // It terminates: asking for one prompt alone is the last step, not a loop.
    expect(changeCalls().length).toBeLessThan(12);
  });
});

describe('readRowChanges: a server without the field, and a read that fails', () => {
  it('a server without the field gets exactly one rejected probe: no column, nothing else asked', async () => {
    answer = () => gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "compiledPromptPartChanges" on type "Query".');
    const ids = Array.from({ length: 120 }, (_, i) => `n${i}`);
    const r = await readRowChanges(client, ids);
    expect(r).toEqual({ served: false, changes: new Map() });
    expect(calls).toHaveLength(1);
  });

  it('an error with no GraphQL code or message at all (a dropped connection) is a failed read, never "not served"', async () => {
    answer = () => Object.assign(new Error(''), { response: { status: 502 } });
    const r = await readRowChanges(client, ['n1']);
    expect(r.served).toBe(true);
    expect(r.changes.get('n1')).toBe('unknown');
  });

  it('a validation failure that does not name the field is a failed read, not "not served"', async () => {
    answer = () => gqlError('GRAPHQL_VALIDATION_FAILED', 'Variable "$nodeRefs" got invalid value');
    const r = await readRowChanges(client, ['n1']);
    expect(r.served).toBe(true);
    expect(r.changes.get('n1')).toBe('unknown');
  });

  it('a read that fails is unknown for every prompt in it, never unchanged, and does not stop the other calls', async () => {
    const ids = Array.from({ length: 120 }, (_, i) => `n${i}`);
    answer = (refs) => (refs.includes('n60') ? new Error('server down') : byDefault(refs));
    const r = await readRowChanges(client, ids);
    expect(ids.slice(50, 100).every((id) => r.changes.get(id) === 'unknown')).toBe(true);
    expect(ids.slice(0, 50).every((id) => r.changes.get(id) === 'unchanged')).toBe(true);
    expect(ids.slice(100).every((id) => r.changes.get(id) === 'unchanged')).toBe(true);
  });

  it('an answer that is not a list is a failed read', async () => {
    answer = () => null as never;
    const r = await readRowChanges(client, ['n1']);
    expect(r.changes.get('n1')).toBe('unknown');
  });

  it('a call queued behind the one that found the field missing is not made', async () => {
    let n = 0;
    answer = (refs) => (++n === 2 ? gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "compiledPromptPartChanges"') : byDefault(refs));
    // 250 ids are five calls of 50: the probe, then three at once, then one queued behind them.
    const r = await readRowChanges(client, Array.from({ length: 250 }, (_, i) => `n${i}`));
    expect(r.served).toBe(false);
    expect(changeCalls()).toHaveLength(4);
  });

  it('a server that stops offering the field part-way shows no column at all', async () => {
    let n = 0;
    answer = (refs) => (++n === 2 ? gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "compiledPromptPartChanges"') : byDefault(refs));
    const r = await readRowChanges(client, Array.from({ length: 120 }, (_, i) => `n${i}`));
    expect(r).toEqual({ served: false, changes: new Map() });
  });
});

describe('readPartsOf', () => {
  const parts = [
    { order: 2, parent: 1, kind: 'include', nodeId: 'p2', revNo: 3, change: 'UNKNOWN' },
    { order: 0, parent: null, kind: 'source', nodeId: 'p0', revNo: 9, change: 'UNCHANGED' },
    { order: 1, parent: 0, kind: 'include', nodeId: 'p1', revNo: 2, change: 'CHANGED' },
  ];

  it('lists the parts in order with their state, and names the ones the page can read', async () => {
    answer = (refs) => [{ nodeId: refs[0], revNo: 7, change: 'CHANGED', parts }];
    nodeBatch = () => [{ id: 'p0', urn: 'hrn:node:example.com:src', loc: 'boot:source' }, { id: 'p1', urn: 'hrn:node:example.com:rule', loc: 'rules:one' }];
    const { served, view } = await readPartsOf(client, 'n1');
    expect(served).toBe(true);
    expect(view).toMatchObject({ state: 'parts', nodeId: 'n1', change: 'changed', revNo: 7 });
    const v = view as Extract<typeof view, { state: 'parts' }>;
    expect(v.parts.map((p) => [p.order, p.parent, p.kind, p.revNo, p.change])).toEqual([[0, null, 'source', 9, 'unchanged'], [1, 0, 'include', 2, 'changed'], [2, 1, 'include', 3, 'unknown']]);
    expect(v.parts.map((p) => p.node?.loc ?? null)).toEqual(['boot:source', 'rules:one', null]);
    expect(v.namesComplete).toBe(true);
    // The node id of a part never goes to the browser: an unnamed part needs only its kind, revision and state.
    expect(v.parts.every((p) => !('nodeId' in p))).toBe(true);
  });

  it('asks only about the one prompt, by id, and reads names in one batch of ids', async () => {
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'UNCHANGED', parts }];
    await readPartsOf(client, 'n1');
    expect(calls.map((c) => c.op)).toEqual(['BulkPartChanges', 'BulkPartNodes']);
    expect(calls[0]!.vars).toEqual({ nodeRefs: ['n1'] });
    expect((calls[1]!.vars.refs as string[]).sort()).toEqual(['p0', 'p1', 'p2']);
  });

  it('no entry is "none": said once, with no reason that could tell an unreadable prompt from a missing one', async () => {
    answer = () => [];
    expect((await readPartsOf(client, 'n1')).view).toEqual({ state: 'none', nodeId: 'n1' });
  });

  it('uses only the entry for the prompt asked about, never a stranger\'s that came first', async () => {
    answer = () => [{ nodeId: 'stranger', revNo: 1, change: 'CHANGED', parts }];
    expect((await readPartsOf(client, 'n1')).view).toEqual({ state: 'none', nodeId: 'n1' });
    answer = () => [{ nodeId: 'stranger', revNo: 1, change: 'CHANGED', parts }, { nodeId: 'n1', revNo: 2, change: 'UNCHANGED', parts: [parts[1]] }];
    const { view } = await readPartsOf(client, 'n1');
    expect(view).toMatchObject({ state: 'parts', nodeId: 'n1', change: 'unchanged', revNo: 2 });
    expect((view as Extract<typeof view, { state: 'parts' }>).parts).toHaveLength(1);
  });

  it('too large, failed, and not served are each their own answer', async () => {
    answer = () => gqlError('BOOT_PROMPT_CHANGES_LIST_TOO_LARGE');
    expect((await readPartsOf(client, 'n1')).view.state).toBe('too-large');
    answer = () => new Error('down');
    expect((await readPartsOf(client, 'n1')).view.state).toBe('failed');
    answer = () => gqlError('GRAPHQL_VALIDATION_FAILED', 'Cannot query field "compiledPromptPartChanges"');
    expect((await readPartsOf(client, 'n1')).served).toBe(false);
  });

  it('an answer the page cannot read whole is a failed read, never a shorter list', async () => {
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'CHANGED', parts: [parts[1], { order: 'x', kind: 'include', nodeId: 'p9', revNo: 1, change: 'CHANGED' }] }];
    expect((await readPartsOf(client, 'n1')).view).toEqual({ state: 'failed', nodeId: 'n1' });
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'CHANGED', parts: 'nope' }];
    expect((await readPartsOf(client, 'n1')).view).toEqual({ state: 'failed', nodeId: 'n1' });
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'CHANGED' }];
    expect((await readPartsOf(client, 'n1')).view).toEqual({ state: 'failed', nodeId: 'n1' });
  });

  it('a part with a kind or parent the page cannot read is a failed read too, not coerced', async () => {
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'CHANGED', parts: [{ order: 0, parent: null, kind: 7, nodeId: 'p0', revNo: 1, change: 'CHANGED' }] }];
    expect((await readPartsOf(client, 'n1')).view.state).toBe('failed');
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'CHANGED', parts: [{ order: 0, parent: 'zero', kind: 'source', nodeId: 'p0', revNo: 1, change: 'CHANGED' }] }];
    expect((await readPartsOf(client, 'n1')).view.state).toBe('failed');
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'CHANGED', parts: [{ order: 0, kind: 'source', nodeId: 'p0', revNo: 1, change: 'CHANGED' }] }];
    expect((await readPartsOf(client, 'n1')).view.state).toBe('parts');
  });

  it('a revision the server did not give stays null, never 0', async () => {
    answer = (refs) => [{ nodeId: refs[0], change: 'UNKNOWN', parts: [{ order: 0, parent: null, kind: 'source', nodeId: 'p0', change: 'UNKNOWN' }] }];
    const { view } = await readPartsOf(client, 'n1');
    const v = view as Extract<typeof view, { state: 'parts' }>;
    expect(v.revNo).toBeNull();
    expect(v.parts[0]!.revNo).toBeNull();
  });

  it('a failed name read leaves the parts, unnamed', async () => {
    answer = (refs) => [{ nodeId: refs[0], revNo: 1, change: 'CHANGED', parts }];
    const failing = { request: async (doc: string, vars?: Record<string, unknown>) => { if (opOf(doc) === 'BulkPartNodes') throw new Error('x'); return client.request(doc, vars); } };
    const { view } = await readPartsOf(failing, 'n1');
    expect((view as Extract<typeof view, { state: 'parts' }>).parts.every((p) => p.node === null)).toBe(true);
    expect((view as Extract<typeof view, { state: 'parts' }>).namesComplete).toBe(false);
  });
});
