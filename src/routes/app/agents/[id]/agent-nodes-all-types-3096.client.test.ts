/**
 * portal#3096 (QGJ B): the Agent page's Nodes tab is one list of every node type, and its search covers them too.
 * The tab, the real /api/agent-nodes and /api/nodes/search routes, and a server that applies the node-type default of
 * hrn:node:hadronmemory.com:specs:cor:api:090:02 (`system` and `chat-message` out unless `allNodeTypes`).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { buildASTSchema, buildSchema, parse, validate, visit } from 'graphql';
import { readFileSync } from 'node:fs';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import {
  AGENT_NODES_LEGACY_QUERY, AGENT_NODES_QUERY, AGENT_NODES_SCOPE_QUERY, NODE_FIND_ALL_TYPES_QUERY, NODE_FIND_QUERY,
} from '$lib/server/queries';
import Page from './+page.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { pageData } from './page-fixture';
import { GET as agentNodes } from '../../../api/agent-nodes/+server';
import { POST as nodeSearch } from '../../../api/nodes/search/+server';

const gql = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: gql }) }));

const sdl = readFileSync('schema/schema.graphql', 'utf8');
const newSchema = buildSchema(sdl);
// The schema as it was before hadron-server#5875: the same one without that one input field.
const oldSchema = buildASTSchema(visit(parse(sdl), {
  InputValueDefinition: (field) => (field.name.value === 'allNodeTypes' ? null : undefined),
}));

const mem = (id: string, name: string) => ({ id, urn: `ama:mem:x:${id}`, name, organizationId: null, visibility: 'PRIVATE' });
const memory = mem('mem-1', 'One');
const row = (id: string, memoryId: string, nodeType: string) => ({
  id, memoryId, loc: `docs:${id}`, name: `Row ${id}`, tags: [], seq: 0, nodeType, description: null, isRunnable: false, outgoingEdges: [],
});
const stored = [
  row('info', 'mem-1', 'info'),
  row('record', 'mem-1', 'record'),
  row('system', 'mem-sys', 'system'),
  row('chat', 'mem-sys', 'chat-message'),
];

let older = false;
let failure: Error | null = null;
/** findNodes as a server answers it; an older one refuses the unknown filter field before running anything. */
function server(doc: string, vars: { memoryIds?: string[]; limit?: number; offset?: number; query?: string | null }) {
  if (doc === AGENT_NODES_SCOPE_QUERY) {
    return Promise.resolve({ agent: { id: 'a', systemMemoryId: 'mem-sys', memoryItems: [{ memory }] } });
  }
  if (failure) return Promise.reject(failure);
  const errors = validate(older ? oldSchema : newSchema, parse(doc));
  if (errors.length) {
    return Promise.reject(Object.assign(new Error('validation'), {
      response: { errors: errors.map((e) => ({ message: e.message, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } })) },
    }));
  }
  const all = /allNodeTypes: true/.test(doc);
  const match = stored.filter((n) => vars.memoryIds!.includes(n.memoryId)
    && (all || (n.nodeType !== 'system' && n.nodeType !== 'chat-message'))
    && (!vars.query || n.name.includes(vars.query)));
  const offset = vars.offset ?? 0;
  // As GraphQL answers: a node carries `urn`, its canonical one, only when the document selects it.
  let selectsUrn = false;
  visit(parse(doc), {
    Field(f) {
      if (f.name.value === 'node' && f.selectionSet?.selections.some((x) => x.kind === 'Field' && x.name.value === 'urn')) selectsUrn = true;
    },
  });
  const answer = (n: (typeof stored)[number]) => (selectsUrn ? { ...n, urn: `ama:node:x:${n.memoryId}:${n.loc}` } : n);
  return Promise.resolve({
    findNodes: { hits: match.slice(offset, offset + (vars.limit ?? 100)).map((node) => ({ node: answer(node), score: null, vector: null })), total: match.length, passages: [], reason: null, degraded: null },
  });
}

async function viaRoutes(input: unknown, init?: RequestInit): Promise<Response> {
  const url = new URL(String(input), 'http://localhost');
  const locals = { token: 'tok-caller' };
  if (url.pathname === '/api/agent-nodes') return agentNodes({ url, locals } as never);
  if (url.pathname === '/api/nodes/search') return nodeSearch({ request: new Request(url, init), locals } as never);
  return new Response('{}', { status: 404 });
}

const mounted: Array<Mounted<Record<string, unknown>>> = [];
beforeEach(() => {
  older = false;
  failure = null;
  gql.mockReset();
  gql.mockImplementation(server);
  vi.stubGlobal('fetch', vi.fn(viaRoutes));
  window.localStorage.clear();
  window.localStorage.setItem('hadron:memoryBrowser:viewMode', 'nodes');
});
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = async () => { for (let i = 0; i < 12; i++) await tick(); };
async function openNodesTab() {
  const data = await pageData('a', { mentionOnly: false }, { memoryItems: [{ id: 'mi', role: 'write', memory }], systemMemoryId: 'mem-sys' });
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data, form: null }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Nodes'))!.click();
  flushSync();
  await settle();
  return m.target;
}
const rows = (root: HTMLElement) => [...root.querySelectorAll('tbody tr')].map((tr) => tr.textContent ?? '');
const listed = (root: HTMLElement) => stored.map((n) => n.id).filter((id) => rows(root).some((r) => r.includes(`Row ${id}`)));
const legacyNotice = (root: HTMLElement) => root.querySelector('[data-testid="agent-nodes-limited"]');
const showHidden = (root: HTMLElement) => [...root.querySelectorAll('label')].find((l) => l.textContent?.includes('Show hidden'));

async function search(root: HTMLElement, q: string) {
  const box = root.querySelector<HTMLInputElement>('input[type="search"], input[placeholder*="Search"]')!;
  vi.useFakeTimers();
  box.value = q;
  box.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
  await vi.advanceTimersByTimeAsync(1000);
  vi.useRealTimers();
  await settle();
}

describe('agent Nodes tab lists every node type (#3096)', () => {
  it('shows system, record and chat-message nodes on first open, and counts them', async () => {
    const root = await openNodesTab();
    expect(listed(root)).toEqual(['info', 'record', 'system', 'chat']);
    expect(showHidden(root)).toBeUndefined();
    expect([...root.querySelectorAll('span')].some((s) => s.textContent?.trim() === '4')).toBe(true);
    expect(rows(root).find((r) => r.includes('Row system'))).toContain('system');
    expect(legacyNotice(root)?.textContent?.trim() ?? '').toBe('');
  });

  // portal#3289: the system memory is not a memory item, so its rows carried no memory URN and borrowed the other one's.
  it('shows each row under its own memory\'s URN, the system memory included', async () => {
    const root = await openNodesTab();
    const chip = (id: string) => rows(root).find((r) => r.includes(`Row ${id}`))!.replace(/\s/g, '');
    expect(chip('system')).toContain('ama:node:x:mem-sys:docs:system');
    expect(chip('system')).not.toContain('mem-1:docs:system');
    expect(chip('info')).toContain('ama:node:x:mem-1:docs:info');
  });

  it('keeps them in the tree as well as the table', async () => {
    window.localStorage.setItem('hadron:memoryBrowser:nodesPane', 'tree');
    const root = await openNodesTab();
    for (const n of stored) expect(root.textContent).toContain(`Row ${n.id}`);
  });

  it('searching the tab finds a system node', async () => {
    const root = await openNodesTab();
    await search(root, 'Row system');
    expect(listed(root)).toEqual(['system']);
  });

  it('searches the system memory even when none of its rows are loaded yet', async () => {
    gql.mockImplementation((doc: string, vars: Parameters<typeof server>[1]) =>
      server(doc, vars).then((r) => {
        const page = r as { findNodes?: { hits: unknown[] } };
        return page.findNodes && !vars.query && vars.memoryIds?.[0] === 'mem-sys' ? { findNodes: { ...page.findNodes, hits: [], total: null } } : r;
      }),
    );
    const root = await openNodesTab();
    await search(root, 'Row system');
    expect(listed(root)).toEqual(['system']);
  });

  it('on a server without allNodeTypes, lists what it can, says so, and search still works', async () => {
    older = true;
    const root = await openNodesTab();
    expect(listed(root)).toEqual(['info', 'record']);
    expect(legacyNotice(root)?.textContent).toContain('system and chat-message');
    await search(root, 'Row record');
    expect(listed(root)).toEqual(['record']);
  });

  it('any other read failure is still the error state, not the fallback', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    failure = new Error('boom');
    const root = await openNodesTab();
    expect(root.querySelector('[data-testid="agent-nodes-error"]')?.textContent).toContain('Could not load');
    expect(legacyNotice(root)?.textContent?.trim() ?? '').toBe('');
    expect(gql.mock.calls.filter((c) => c[0] !== AGENT_NODES_SCOPE_QUERY)).toHaveLength(1);
  });
});

describe('the every-type documents (#3096)', () => {
  // A server without the field refuses a document that names it, so each pair is two documents. They must not drift.
  it.each([
    ['list', AGENT_NODES_QUERY, AGENT_NODES_LEGACY_QUERY],
    ['search', NODE_FIND_ALL_TYPES_QUERY, NODE_FIND_QUERY],
  ])('the %s documents differ only in allNodeTypes and the operation name', (_, all, plain) => {
    const bare = (doc: string) => doc.replace(/,? ?allNodeTypes: true/, '').replace(/query \w+\(/, 'query (').replace(/\s+/g, ' ');
    expect(all).toContain('allNodeTypes: true');
    expect(plain).not.toContain('allNodeTypes');
    expect(bare(all)).toBe(bare(plain));
  });
});
