/**
 * portal#3727: comments kept in a memory read THAT memory's image switch, on the REAL node page with the REAL loader. A comment holding a
 * remote image shows it as the text written when the switch is off or unread, and as an image only when it is on. Pinned at the page, because
 * the component alone cannot tell whether the page hands it the memory's answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY } from '$lib/server/queries';
import { MEMORY_AUTHORED_IMAGES_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
// Static imports: the page is large (see form-ids.client.test.ts).
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision: 4,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null },
};
// A `knowledge` memory takes comments (hrn:node:hadronmemory.com:specs:cor:dmo:110:02).
const PARENT = {
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false,
  activeOrgId: 'org-1',
  user: { id: 'u1' },
};

beforeEach(() => {
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: NODE };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 0, items: [] } };
    if (doc === NODE_COMMENT_SUMMARY_QUERY) {
      return { node: { id: 'leaf-pk', revision: 4, memory: { id: 'mem-A', urn: PARENT.graph.urn }, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } };
    }
    if (doc === SELF_MEMORY_ACCESS_QUERY) return { effectiveAccess: { canWrite: true, canManage: false } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});

async function settle() {
  for (let i = 0; i < 10; i++) await tick();
  flushSync();
}

async function mountPage(search = '', parent: typeof PARENT = PARENT) {
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/memories/mem-A/nodes/leaf-pk${search}`),
    parent: vi.fn().mockResolvedValue(parent),
  } as never)) as Record<string, unknown>;
  const props = reactiveProps<Record<string, unknown>>({ data: { ...parent, ...loaded }, form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return m;
}


const REMOTE = 'https://tracker.example/c.png?u=1';
const actor = (id: string) => ({ id, name: null, handle: 'ana', urn: null });
const comment = {
  id: 'c1', urn: 'hrn:node:acme.com:mem-a:comments:c1',
  target: { id: 'leaf-pk', urn: 'hrn:node:acme.com:mem-a:foo', name: 'Foo', nodeType: 'info', revSeq: 4 },
  threadRootId: null, isTopLevel: true, anchorRevision: 4, anchorApprovalHash: 'a'.repeat(64), anchorIsCurrent: true, quote: null,
  body: `look: ![probe](${REMOTE})`, state: 'OPEN', deleted: false, deletedAt: null, deletedBy: null, editedAt: null, editedBy: null,
  resolvedAt: null, resolvedBy: null, author: { kind: 'USER', worker: null, user: actor('u2'), agent: null, app: null }, provenanceUser: null,
  createdAt: '2026-10-05T18:00:00.000Z', updatedAt: null, revSeq: 1, viewerIsAuthor: false,
};

function answerImages(setting: 'on' | 'off' | 'fails') {
  const answer = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 1, items: [{ replyCount: 0, root: comment, replies: [] }] } };
    if (doc === MEMORY_AUTHORED_IMAGES_QUERY) {
      if (setting === 'fails') throw new Error('boom');
      return { memory: { id: 'mem-A', authoredRemoteImages: { enabled: setting === 'on', isSet: true } } };
    }
    return answer(doc);
  });
}
const commentBox = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid="discussion-panel"]')!;

describe('comments on the node page follow the memory image switch (#3727)', () => {
  it('off: the remote image is the text written, with no <img> and no request', async () => {
    answerImages('off');
    const { target } = await mountPage('?tab=discussion');
    const box = commentBox(target);
    expect(box.textContent).toContain('probe');
    expect(box.querySelector('img, [src]')).toBeNull();
    expect(document.querySelector('img')).toBeNull();
  });

  it('unread: fails closed, the same as off', async () => {
    answerImages('fails');
    const { target } = await mountPage('?tab=discussion');
    expect(commentBox(target).textContent).toContain('probe');
    expect(commentBox(target).querySelector('img, [src]')).toBeNull();
  });

  it('on: the same comment shows the image', async () => {
    answerImages('on');
    const { target } = await mountPage('?tab=discussion');
    expect(commentBox(target).querySelector('img')?.getAttribute('src')).toBe(REMOTE);
  });
});
