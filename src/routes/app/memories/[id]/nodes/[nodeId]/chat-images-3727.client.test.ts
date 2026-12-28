/**
 * portal#3727 — the PAGE wiring of a memory chat's image switch, on both surfaces that show a chat thread, over the REAL loaders. A component
 * test cannot see a page that forgets to hand the loader's answer on (`images={…}` replaced by nothing leaves it green), so the answer travels
 * loader -> page -> ChatThread here exactly as shipped, with a remote image in a message and the browser's requests counted.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { MEMORY_AUTHORED_IMAGES_QUERY, NODE_BY_ID_QUERY, NODES_BY_LOC_PREFIX_QUERY } from '$lib/server/queries';
import { serveMemoryReads } from '$lib/test/serveMemoryReads';
import NodePage from './+page.svelte';
import { load as loadNode } from './+page.server';
import FullScreenPage from './chat/+page.svelte';
import { load as loadFullScreen } from './chat/+page.server';

const MEM = 'mem-1';
const REMOTE = 'https://tracker.example/beacon.png?who=reader';
const RAW = 'https://tracker.example/raw.gif';
const reads = serveMemoryReads([], { id: MEM, urn: 'hrn:mem:acme.com:notes' });
const mockRequest = vi.fn();
const mockLoadChatMessages = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$lib/server/team-chat', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadChatMessages: (...a: unknown[]) => mockLoadChatMessages(...a),
}));

const PARENT = {
  graph: { id: MEM, urn: 'hrn:mem:acme.com:notes', name: 'Acme Notes', class: 'knowledge', appId: 'app-1' },
  graphNodes: [], isConsumerMode: false, activeOrgId: 'org-1', user: { id: 'u1' },
};
const NODE = {
  id: 'chat-pk', memoryId: MEM, loc: 'chats:team', name: 'chat', nodeType: 'chat',
  alias: null, description: null, content: null, abstract: null,
  data: null, properties: null, tags: [], seq: null, isRunnable: null,
  createdAt: '', updatedAt: '', outgoingEdges: [], incomingEdges: [],
  memory: { id: MEM, urn: 'hrn:mem:acme.com:notes', name: 'Acme Notes', appId: 'app-1', app: { id: 'app-1', name: 'Atlas', urn: 'hrn:app:acme.com:atlas' } },
};
const MESSAGE = { id: 'm1', author: 'ada', content: `see ![remote](${REMOTE}) and <img src="${RAW}" alt="raw"> done`, createdAt: '2026-08-14T09:00:00Z', nodeData: { loc: 'chats:team:messages:1' } };

let setting: unknown;
beforeEach(() => {
  mockRequest.mockReset();
  mockLoadChatMessages.mockReset().mockResolvedValue({ messages: [MESSAGE], total: 1, hasOlder: false, offset: 0 });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  setStubPage(`http://localhost/app/memories/${MEM}/nodes/chat-pk`, { id: MEM, nodeId: 'chat-pk' });
  mockRequest.mockImplementation(async (doc: string, vars?: Record<string, unknown>) => {
    if (doc === MEMORY_AUTHORED_IMAGES_QUERY) {
      if (setting instanceof Error) throw setting;
      return { memory: { id: MEM, authoredRemoteImages: setting } };
    }
    const served = reads(doc, vars);
    if (served !== undefined) return served;
    if (doc === NODE_BY_ID_QUERY) return { node: NODE };
    if (doc === NODES_BY_LOC_PREFIX_QUERY) return { findNodes: { hits: [] } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
async function settle() { for (let i = 0; i < 10; i++) await tick(); flushSync(); }
const requests = (t: HTMLElement) => [...t.querySelectorAll('img, [src], [srcset]')].map((e) => e.outerHTML).filter((h) => h.includes('tracker.example'));

const SURFACES = [
  ['node-detail inline chat', NodePage, loadNode, `/app/memories/${MEM}/nodes/chat-pk?tab=chat`],
  ['full-screen chat route', FullScreenPage, loadFullScreen, `/app/memories/${MEM}/nodes/chat-pk/chat`],
] as const;

describe.each(SURFACES)('portal#3727 chat page wiring: %s', (_name, Page, load, path) => {
  async function mountSurface() {
    const loaded = (await load({
      params: { id: MEM, nodeId: 'chat-pk' },
      locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
      url: new URL(`http://localhost${path}`),
      parent: vi.fn().mockResolvedValue(PARENT),
    } as never)) as Record<string, unknown>;
    const props = reactiveProps<Record<string, unknown>>({ data: { ...PARENT, ...loaded }, form: null });
    const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await settle();
    return m.target;
  }

  it.each([
    ['off', { enabled: false, isSet: false }],
    ['a null field', null],
    ['a failed read', new Error('boom')],
    ['a malformed answer', { enabled: 'true', isSet: true }],
  ])('%s: the message shows its images as the text written, with no request', async (_n, answer) => {
    setting = answer;
    const target = await mountSurface();
    expect(target.textContent).toContain(`![remote](${REMOTE})`);
    expect(requests(target)).toEqual([]);
  });

  it('on: the message shows its images', async () => {
    setting = { enabled: true, isSet: true };
    const target = await mountSurface();
    const srcs = [...target.querySelectorAll('img')].map((i) => i.getAttribute('src'));
    expect(srcs).toEqual(expect.arrayContaining([REMOTE, RAW]));
  });
});
