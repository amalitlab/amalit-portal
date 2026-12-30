/**
 * Answering a question on its page opens the next unanswered question of its log (Holger's design feedback, 2026-12-30).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import { navigationCalls, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_APPROVAL_QUERY } from '$lib/server/queries';
import { QUESTION_BY_REF_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
// Static imports: the page is large (see form-ids.client.test.ts).
import Page from './+page.svelte';
import { load } from './+page.server';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const NODE = {
  role: 'question',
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
  resetNavigationCalls();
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

async function mountPage(form: unknown, search = '', parent: typeof PARENT = PARENT, extra: Record<string, unknown> = {}) {
  const loaded = (await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL(`http://localhost/app/memories/mem-A/nodes/leaf-pk${search}`),
    parent: vi.fn().mockResolvedValue(parent),
  } as never)) as Record<string, unknown>;
  const props = reactiveProps<Record<string, unknown>>({ data: { ...parent, ...loaded, ...extra }, form });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return m;
}


const QUESTION = {
  id: 'q-1', urn: 'hrn:node:acme.com:m:q', portalUrl: null, code: 'Q1', title: 'Which?', background: null, whyNow: null, priority: 'NORMAL',
  tier: 'APPROVED', authorizes: false, state: 'ANSWERED_UNCONFIRMED', answered: true, revSeq: 4, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: '2026-11-18T10:00:00Z', answeredAt: '2026-11-18T11:00:00Z', options: [],
  recommendation: null, noRecommendationReason: null, answer: null, answers: [], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  deciders: [], assignee: null, effectiveAssignee: null, askedBy: null, withdrawn: null,
};
function serve(question: unknown) {
  const base = mockRequest.getMockImplementation()!;
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === QUESTION_BY_REF_QUERY) return { question };
    if (doc === NODE_APPROVAL_QUERY) return { node: { id: NODE.id, revision: NODE.revision, approvalStatus: { state: 'NOT_APPROVED', approval: null } } };
    return base(doc);
  });
}
const NEXT = { code: 'Q2', title: 'And this?', href: '/app/memories/mem-A/nodes/next-pk' };
const NAV = { questionNav: { position: 1, total: 2, prev: null, next: NEXT, advance: NEXT } };
const gotos = () => navigationCalls.filter((c) => c.fn === 'goto').map((c) => c.args[0]);

describe('after an answer, the page opens the next unanswered question', () => {
  it('a successful answer goes to the next open question, once', async () => {
    serve({ ...QUESTION, tier: 'ANSWERED', state: 'OPEN', answered: false });
    const m = await mountPage({ kind: 'answerQuestion', ok: true, message: 'Answered.' }, '', PARENT, NAV);
    expect(gotos()).toEqual([NEXT.href]);
    m.props.data = { ...(m.props.data as Record<string, unknown>) };
    await settle();
    expect(gotos()).toEqual([NEXT.href]);
  });

  it('a refused answer, an Undo or a Withdraw stays on the question', async () => {
    serve({ ...QUESTION, tier: 'ANSWERED', state: 'OPEN', answered: false });
    for (const form of [
      { kind: 'answerQuestion', ok: false, error: 'Changed since you read it.' },
      { kind: 'retractQuestionAnswer', ok: true, message: 'Taken back.' },
      { kind: 'withdrawQuestion', ok: true, message: 'Withdrawn.' },
    ]) {
      const m = await mountPage(form, '', PARENT, NAV);
      m.unmount();
      mounted.pop();
    }
    expect(gotos()).toEqual([]);
  });

  it('with no other open question there is nowhere to go, so it stays', async () => {
    serve({ ...QUESTION, tier: 'ANSWERED', state: 'OPEN', answered: false });
    await mountPage({ kind: 'answerQuestion', ok: true, message: 'Answered.' }, '', PARENT, { questionNav: null });
    expect(gotos()).toEqual([]);
  });
});

describe('a question page offers only the sections that apply to a question', () => {
  const tabNames = (t: HTMLElement) => [...t.querySelectorAll('[role=tab]')].map((b) => (b.textContent ?? '').trim().split(/\s/)[0]);
  it('no Abstract, Flow, Edges or Settings; Revisions stays (its revisions take labels)', async () => {
    serve({ ...QUESTION, tier: 'ANSWERED', state: 'OPEN', answered: false });
    const { target } = await mountPage(null);
    const names = tabNames(target);
    expect(names).toContain('Content');
    expect(names).toContain('Revisions');
    for (const hidden of ['Abstract', 'Flow', 'Edges', 'Settings']) expect(names).not.toContain(hidden);
  });
});
