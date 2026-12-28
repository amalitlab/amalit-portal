/**
 * portal#3727: a chat is kept in a memory, so both loaders that feed a chat thread hand the page THAT memory's switch for authored remote
 * images. A read that fails, a null field and a malformed answer all reach the page as `null`, which the page reads as "show the text".
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MEMORY_AUTHORED_IMAGES_QUERY, NODE_BY_ID_QUERY } from '$lib/server/queries';
import { serveMemoryReads } from '$lib/test/serveMemoryReads';

const reads = serveMemoryReads([], { id: 'mem-1', urn: 'hrn:mem:acme.com:notes' });
const mockRequest = vi.fn();
const mockLoadChatMessages = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));
vi.mock('$lib/server/team-chat', async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  loadChatMessages: (...a: unknown[]) => mockLoadChatMessages(...a),
}));

const chatRow = {
  id: 'chat-pk', memoryId: 'mem-1', memory: { id: 'mem-1', urn: 'hrn:mem:acme.com:notes', name: 'notes', appId: null },
  loc: 'chats:team', name: 'Team chat', nodeType: 'chat', alias: null, description: null, content: null, abstract: null,
  data: null, properties: null, tags: [], seq: null, isRunnable: null, createdAt: '', updatedAt: '', outgoingEdges: [], incomingEdges: [],
};

let setting: unknown;
let settingRequests: Array<Record<string, unknown> | undefined>;
beforeEach(() => {
  mockRequest.mockReset();
  mockLoadChatMessages.mockReset().mockResolvedValue({ messages: [], total: 0, hasOlder: false, offset: 0 });
  settingRequests = [];
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  mockRequest.mockImplementation(async (doc: string, vars?: Record<string, unknown>) => {
    if (doc === MEMORY_AUTHORED_IMAGES_QUERY) {
      settingRequests.push(vars);
      if (setting instanceof Error) throw setting;
      return { memory: { id: 'mem-1', authoredRemoteImages: setting } };
    }
    const served = reads(doc, vars);
    if (served !== undefined) return served;
    if (doc === NODE_BY_ID_QUERY) return { node: chatRow };
    return { memories: { items: [], total: 0 }, nodes: { items: [], total: 0 } };
  });
});

const parent = () => vi.fn().mockResolvedValue({ graphNodes: [], graph: { id: 'mem-1', urn: 'hrn:mem:acme.com:notes', appId: null }, isConsumerMode: false, activeOrgId: 'org-1' });
async function fullScreen(urlMemory = 'mem-1') {
  const { load } = await import('./chat/+page.server');
  return (await load({ params: { id: urlMemory, nodeId: 'chat-pk' }, locals: { token: 'tok' }, url: new URL('http://localhost/app/memories/mem-1/nodes/chat-pk/chat'), parent: parent() } as never)) as Record<string, unknown>;
}
async function inline(urlMemory = 'mem-1') {
  const { load } = await import('./+page.server');
  return (await load({ params: { id: urlMemory, nodeId: 'chat-pk' }, locals: { token: 'tok' }, url: new URL('http://localhost/app/memories/mem-1/nodes/chat-pk'), parent: parent() } as never)) as Record<string, unknown>;
}

describe.each([
  ['full-screen chat route', fullScreen],
  ['node-detail inline chat', inline],
])('%s hands the page the memory switch (#3727)', (_name, run) => {
  it('on: the answer reaches the page, asked about the node\'s own memory', async () => {
    setting = { enabled: true, isSet: true };
    expect((await run()).authoredImages).toEqual({ enabled: true, isSet: true });
    expect(settingRequests).toEqual([{ ref: 'mem-1' }]);
  });

  it('off: the answer reaches the page as off', async () => {
    setting = { enabled: false, isSet: false };
    expect((await run()).authoredImages).toEqual({ enabled: false, isSet: false });
  });

  it.each([
    ['a failed read', new Error('boom')],
    ['a null field', null],
    ['a malformed answer', { enabled: 'yes', isSet: true }],
  ])('%s is null: the page shows the text', async (_n, answer) => {
    setting = answer;
    expect((await run()).authoredImages).toBeNull();
  });
});

// The URL names a memory, but the switch that governs a node's text is the one of the memory the node is KEPT in. Both loaders first redirect
// a URL whose memory is not the node's (#237), so the setting is only ever read once the two are the same id. Pinned here: a URL naming
// another memory redirects to the node's own memory, and no setting is read for it, so no answer about the wrong memory can reach the page.
describe.each([
  ['full-screen chat route', fullScreen, '/chat'],
  ['node-detail inline chat', inline, ''],
])('%s never reads a setting for a memory the node is not in (#3727)', (_name, run, suffix) => {
  it('redirects to the node\'s memory and asks nothing about the URL\'s', async () => {
    const outcome = await run('mem-URL').then(() => null, (e: unknown) => e as { status?: number; location?: string });
    expect(outcome?.status).toBe(303);
    expect(outcome?.location).toBe(`/app/memories/mem-1/nodes/chat-pk${suffix}`);
    expect(settingRequests).toEqual([]);
  });
});
