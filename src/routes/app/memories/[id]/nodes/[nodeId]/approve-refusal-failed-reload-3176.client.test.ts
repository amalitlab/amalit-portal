/**
 * portal#3176: a refused Approve (409 or 403) is still on screen when the reload that follows it FAILS.
 *
 * Kit then either loads a new document (both data requests fail) or shows an error page (only the first one does).
 * Neither keeps page memory, so the refusal is held in this tab's storage. jsdom runs no kit, so the two are staged
 * here: the page is left exactly as a failed reload leaves it (`invalidateAll()` never resolves, no new data), then
 * taken down, and either a fresh page or the error page is mounted over the same storage.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, setStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhancedWithResult, beginEnhanced } from '$lib/test/stubs/app-forms';
import { holdInvalidateAll, navigationGuards, resetNavigationGuards } from '$lib/test/stubs/app-navigation';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_APPROVAL_QUERY, QUESTION_BY_REF_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
import Page from './+page.svelte';
import AppError from '../../../../+error.svelte';
import RootError from '../../../../../+error.svelte';
import { load } from './+page.server';
import { dropApproveRefusalElsewhere } from '$lib/approve-refusal-marker';

const mockRequest = vi.fn();
vi.mock('$lib/server/api', () => ({ gqlClient: () => ({ request: mockRequest }) }));
vi.mock('$lib/server/guards', () => ({ requireNonConsumer: vi.fn().mockResolvedValue(undefined) }));

const REFUSAL = 'This node changed since you opened it. Review it, then approve again.';
const DENIED = 'Only a decider can approve.';
let revision = 4;
let approvalState: 'NOT_APPROVED' | 'APPROVED' | 'NOT_APPLICABLE' = 'NOT_APPROVED';
let asQuestion = false;
let questionState = 'ANSWERED_UNCONFIRMED';
let canWrite = true;
let viewer = 'u1';
/** Every POST the page's forms sent, as kit's enhance would: the stub form driver sends none itself, so `post()` stands in for it. */
let posts: string[] = [];
const post = async (form: HTMLFormElement) => { await fetch(form.action, { method: 'POST', body: new FormData(form) }); };

const node = () => ({
  role: asQuestion ? 'question' : 'info',
  id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', revision,
  nodeType: 'info', alias: null, description: null, content: 'body', abstract: null,
  tokens: null, tags: [], seq: null, data: null, properties: null, ownerRepo: null,
  isRunnable: false, createdAt: '2026-10-01T00:00:00Z', updatedAt: '2026-10-01T00:00:00Z',
  outgoingEdges: [], incomingEdges: [],
  memory: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', appId: null },
});
const PARENT = {
  graph: { id: 'mem-A', urn: 'hrn:mem:acme.com:mem-a', name: 'Mem A', class: 'knowledge', isEncrypted: false },
  graphNodes: [{ id: 'leaf-pk', memoryId: 'mem-A', loc: 'foo', name: 'Foo', nodeType: 'info', tags: [] }],
  isConsumerMode: false, activeOrgId: 'org-1', user: { id: 'u1' },
};
// The memory layout supplies canWriteMemory; a read-only reader has it false.
const layoutAccess = () => ({ canWriteMemory: canWrite });
const QUESTION = () => ({
  id: 'q-1', urn: 'hrn:node:acme.com:m:q', portalUrl: null, code: 'Q1', title: 'Which?', background: null, whyNow: null, priority: 'NORMAL',
  tier: 'APPROVED', authorizes: false, state: questionState, answered: true, revSeq: revision, viewerIsDecider: true, viewerMayAnswer: true,
  neededBy: null, defaultAction: null, askedAt: '2026-11-18T10:00:00Z', answeredAt: '2026-11-18T11:00:00Z', options: [],
  recommendation: null, noRecommendationReason: null, answer: null, answers: [], blocks: [], sources: [], specsTouched: [], specsMustChange: [],
  deciders: [], assignee: null, effectiveAssignee: null, askedBy: null, withdrawn: null,
});

beforeEach(() => {
  revision = 4; approvalState = 'NOT_APPROVED'; asQuestion = false; questionState = 'ANSWERED_UNCONFIRMED'; canWrite = true; posts = [];
  viewer = 'u1'; window.sessionStorage.clear(); resetNavigationGuards();
  vi.stubGlobal('fetch', vi.fn(async (url: unknown, init?: { method?: string }) => { if (init?.method === 'POST') posts.push(String(url)); return new Response('{}'); }));
  mockRequest.mockReset();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  setStubPage('http://localhost/app/memories/mem-A/nodes/leaf-pk', { id: 'mem-A', nodeId: 'leaf-pk' });
  mockRequest.mockImplementation(async (doc: string) => {
    if (doc === NODE_BY_ID_QUERY || doc === NODE_QUERY) return { node: node() };
    if (doc === NODE_REVISIONS_PAGE_QUERY) return { nodeRevisionsPage: { items: [], total: 0, hasMore: false } };
    if (doc === COMMENT_THREADS_QUERY) return { commentThreads: { total: 0, items: [] } };
    if (doc === NODE_COMMENT_SUMMARY_QUERY) return { node: { id: 'leaf-pk', revision, memory: { id: 'mem-A', urn: PARENT.graph.urn }, commentSummary: { openThreads: 0, resolvedThreads: 0, comments: 0, viewerOpenThreadId: null } } };
    if (doc === SELF_MEMORY_ACCESS_QUERY) return { effectiveAccess: { canWrite, canManage: false } };
    if (doc === QUESTION_BY_REF_QUERY) return { question: QUESTION() };
    if (doc === NODE_APPROVAL_QUERY) return { node: { id: 'leaf-pk', revision, approvalStatus: { state: approvalState, approval: null } } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function settle() { for (let i = 0; i < 10; i++) await tick(); flushSync(); }
const loadData = async () => ({
  ...PARENT,
  user: { id: viewer },
  ...layoutAccess(),
  ...((await load({
    params: { id: 'mem-A', nodeId: 'leaf-pk' },
    locals: { token: 'tok', user: { id: 'u1' }, impersonation: null },
    url: new URL('http://localhost/app/memories/mem-A/nodes/leaf-pk'),
    parent: vi.fn().mockResolvedValue(PARENT),
  } as never)) as Record<string, unknown>),
});
let props: Record<string, unknown>;
async function mountPage() {
  props = reactiveProps<Record<string, unknown>>({ data: await loadData(), form: null });
  const m = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return m;
}
/** What `invalidateAll()` does: a fresh load reaches the component through BOTH the page store and the `data` prop, with no `form`. */
async function reload() {
  const data = await loadData();
  page.update((p) => ({ ...p, form: null, data }));
  props.data = data; props.form = null;
  await settle();
}
const refusal = (status: number, text: string) => ({
  type: 'failure' as const, status,
  data: { form: { id: 'approveNode', valid: true, posted: true, errors: {}, data: { _kind: 'approveNode', revision: 4 }, message: { type: 'error', text } } },
});
/** Press Approve and deliver `result`: kit hands the answer to the page as its `form` prop as well. */
async function press(form: HTMLFormElement, result: ReturnType<typeof refusal>) {
  await submitEnhancedWithResult(form, result, { update: async () => {}, beforeResult: () => post(form) });
  props.form = result.data;
  await settle();
}
const approveForm = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/approveNode"]')!;
const waitForApprove = async (t: HTMLElement) => { await vi.waitFor(() => expect(approveForm(t)).not.toBeNull()); return approveForm(t); };
const alertsWith = (t: HTMLElement, text: string) => [...t.querySelectorAll('[role=alert]')].filter((a) => (a.textContent ?? '').includes(text));

const KEY = 'portal:approve-refusal';
const PATH = '/app/memories/mem-A/nodes/leaf-pk';

/** Press Approve, get `status` back, and have the reload that follows never deliver: the page is then taken down. */
async function refusedThenReloadFails(status = 409, text = REFUSAL, then: () => void = () => {}) {
  // An earlier error page left its own URL in the page store.
  setStubPage(`http://localhost${PATH}`, { id: 'mem-A', nodeId: 'leaf-pk' });
  const first = await mountPage();
  const form = await waitForApprove(first.target);
  then();
  holdInvalidateAll();
  await press(form, refusal(status, text));
  first.unmount(); mounted.pop();
}
/** How the next document says it arrived. Kit's fallback is a plain navigation from the page it replaces. */
function arrival(referrer: string, type = 'navigate') {
  vi.spyOn(document, 'referrer', 'get').mockReturnValue(referrer);
  vi.spyOn(performance, 'getEntriesByType').mockImplementation((kind: string) => (kind === 'navigation' ? [{ type } as never] : []));
}
/** The document kit loads in place of the failed reload, unless `arrived` says it came some other way. */
async function newDocument(arrived: () => void = () => arrival(window.location.href)) {
  window.history.replaceState(null, '', PATH);
  arrived();
  resetNavigationGuards();
  const m = await mountPage();
  await settle();
  return m;
}
async function errorPage(Boundary: unknown, pathname = PATH) {
  page.update((p) => ({ ...p, url: new URL(`http://localhost${pathname}`), params: {}, route: { id: null }, status: 500, error: new Error('Internal Error'), data: { user: { id: viewer } } }));
  const m = mountComponent(Boundary as never, {} as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await settle();
  return m;
}
/** Kit's two navigation callbacks: `beforeNavigate` for an ATTEMPT, `afterNavigate` once a client-side one commits. */
function navigate(to: string | null, { willUnload = false, committed = true } = {}) {
  const nav = { type: willUnload ? 'leave' : 'link', willUnload, from: { url: new URL(`http://localhost${PATH}`) }, to: to === null ? null : { url: new URL(`http://localhost${to}`) }, cancel: () => {} };
  const call = (fn: string) => { for (const g of navigationGuards) if (g.fn === fn) (g.callback as (n: unknown) => void)(nav); };
  call('beforeNavigate');
  if (committed && !willUnload) call('afterNavigate');
}
const takeDown = () => { while (mounted.length) mounted.pop()!.unmount(); };

describe('portal#3176: the refusal outlasts a reload that fails', () => {
  it('node page, 409: shown once by the new document, and nothing was approved or sent again', async () => {
    await refusedThenReloadFails(409, REFUSAL, () => { revision = 5; });
    const { target } = await newDocument();
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
    expect((await waitForApprove(target)).textContent).toContain('5');
    expect(target.querySelector('[data-testid=approval-success]')).toBeNull();
    expect(posts).toHaveLength(1);
  });

  it('question card, 409: shown in the card by the new document', async () => {
    asQuestion = true;
    await refusedThenReloadFails();
    const { target } = await newDocument();
    await vi.waitFor(() => expect(target.querySelector('[data-testid=question-approval-error]')?.textContent).toBe(REFUSAL));
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
  });

  it('403 on a page that no longer offers Approve: withdrawn question, and read-only', async () => {
    for (const change of [() => { questionState = 'WITHDRAWN'; }, () => { canWrite = false; }]) {
      asQuestion = true; questionState = 'ANSWERED_UNCONFIRMED'; canWrite = true;
      await refusedThenReloadFails(403, DENIED, change);
      const { target } = await newDocument();
      await vi.waitFor(() => expect(approveForm(target)).toBeNull());
      expect(alertsWith(target, DENIED)).toHaveLength(1);
      takeDown();
    }
  });

  it('the error page kit shows instead says it too, at the app and at the root boundary', async () => {
    for (const Boundary of [AppError, RootError]) {
      await refusedThenReloadFails();
      const { target } = await errorPage(Boundary);
      expect(alertsWith(target, REFUSAL)).toHaveLength(1);
      takeDown();
    }
  });

  it('an error page kit keeps mounted drops it at the next error, another page, or another viewer', async () => {
    const changes: Array<(p: Record<string, unknown>) => Record<string, unknown>> = [
      (p) => ({ ...p, error: new Error('again') }),
      (p) => ({ ...p, url: new URL('http://localhost/app/apps') }),
      (p) => ({ ...p, status: 404 }),
      (p) => ({ ...p, data: { user: { id: 'u2' } } }),
    ];
    for (const change of changes) {
      await refusedThenReloadFails();
      const { target } = await errorPage(AppError);
      expect(alertsWith(target, REFUSAL)).toHaveLength(1);
      page.update((p) => change(p as never) as never);
      await settle();
      expect(alertsWith(target, REFUSAL), change.toString()).toHaveLength(0);
      takeDown();
    }
  });

  it('the error page announcer is there, empty and not hidden, before it has anything to say', async () => {
    const { target } = await errorPage(AppError);
    const announcer = target.querySelector('[data-testid=approve-refusal-page]')!;
    expect(announcer.getAttribute('role')).toBe('alert');
    expect(announcer.textContent).toBe('');
    expect(announcer.className).not.toContain('empty:hidden');
  });

  it('only the reload fallback shows it: not a back button, a user reload, a typed address or a return from elsewhere', async () => {
    for (const [name, referrer, type] of [
      ['back button', `${window.location.origin}${PATH}`, 'back_forward'],
      ['user reload', `${window.location.origin}${PATH}`, 'reload'],
      ['typed address', '', 'navigate'],
      ['from another site', 'https://elsewhere.invalid/', 'navigate'],
      ['the same path on another site', `https://elsewhere.invalid${PATH}`, 'navigate'],
      ['from another portal page', `${window.location.origin}/app/apps`, 'navigate'],
    ]) {
      await refusedThenReloadFails();
      const { target } = await newDocument(() => arrival(referrer, type));
      expect(alertsWith(target, REFUSAL), name).toHaveLength(0);
      expect(window.sessionStorage.getItem(KEY), name).toBeNull();
      takeDown();
    }
  });

  it('keeps only the refusal copy and what matches it: nothing that could approve', async () => {
    await refusedThenReloadFails();
    const kept = JSON.parse(window.sessionStorage.getItem(KEY)!) as Record<string, unknown>;
    expect(Object.keys(kept).sort()).toEqual(['at', 'node', 'path', 'text', 'viewer']);
    expect(kept).toMatchObject({ viewer: 'u1', node: 'leaf-pk', path: PATH, text: REFUSAL });
  });

  it('one document only', async () => {
    await refusedThenReloadFails();
    await newDocument();
    takeDown();
    const { target } = await newDocument();
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
    takeDown();
    await refusedThenReloadFails();
    await errorPage(RootError);
    takeDown();
    expect(alertsWith((await errorPage(RootError)).target, REFUSAL)).toHaveLength(0);
  });

  it('another node never shows it, and discards it', async () => {
    await refusedThenReloadFails();
    const stored = window.sessionStorage.getItem(KEY)!;
    window.sessionStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(stored), node: 'other-pk', path: '/app/memories/mem-A/nodes/other-pk' }));
    const { target } = await newDocument();
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    takeDown();
    await refusedThenReloadFails();
    expect(alertsWith((await errorPage(AppError, '/app/dashboard')).target, REFUSAL)).toHaveLength(0);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('another signed-in or impersonated viewer never shows it', async () => {
    await refusedThenReloadFails();
    viewer = 'u2';
    const { target } = await newDocument();
    expect(alertsWith(target, REFUSAL)).toHaveLength(0);
    takeDown();
    viewer = 'u1';
    await refusedThenReloadFails();
    viewer = 'u2';
    expect(alertsWith((await errorPage(RootError)).target, REFUSAL)).toHaveLength(0);
  });

  it('gone once the node reads approved', async () => {
    await refusedThenReloadFails(409, REFUSAL, () => { approvalState = 'APPROVED'; });
    const { target } = await newDocument();
    await vi.waitFor(() => expect(alertsWith(target, REFUSAL)).toHaveLength(0));
  });

  it('an ordinary reload keeps nothing for a later document', async () => {
    const first = await mountPage();
    await press(await waitForApprove(first.target), refusal(409, REFUSAL));
    await reload();
    expect(alertsWith(first.target, REFUSAL)).toHaveLength(1);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    takeDown();
    expect(alertsWith((await newDocument()).target, REFUSAL)).toHaveLength(0);
  });

  it('the next press discards the kept copy before any answer', async () => {
    const { target } = await mountPage();
    const form = await waitForApprove(target);
    holdInvalidateAll();
    await press(form, refusal(409, REFUSAL));
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    await beginEnhanced(await waitForApprove(target));
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('a committed client-side navigation discards it; a cancelled one, the same page or the document unloading does not', async () => {
    for (const [name, to, how, kept] of [
      ['committed', '/app/dashboard', {}, false],
      ['cancelled by another guard', '/app/dashboard', { committed: false }, true],
      ['same page', PATH, {}, true],
      ['the failed reload unloading', null, { willUnload: true }, true],
    ] as const) {
      const { target } = await mountPage();
      const form = await waitForApprove(target);
      holdInvalidateAll();
      await press(form, refusal(409, REFUSAL));
      navigate(to, how);
      expect(window.sessionStorage.getItem(KEY) !== null, name).toBe(kept);
      takeDown();
      resetNavigationGuards();
    }
  });

  it('a new document at another path discards it; one at the same path does not', async () => {
    await refusedThenReloadFails();
    dropApproveRefusalElsewhere(PATH);
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    dropApproveRefusalElsewhere('/app/dashboard');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    window.sessionStorage.setItem(KEY, '{');
    dropApproveRefusalElsewhere(PATH);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  it('storage that throws changes nothing: the page holds the refusal as before', async () => {
    for (const method of ['getItem', 'setItem', 'removeItem'] as const) vi.spyOn(Storage.prototype, method).mockImplementation(() => { throw new Error('blocked'); });
    const { target } = await mountPage();
    await press(await waitForApprove(target), refusal(409, REFUSAL));
    await reload();
    expect(alertsWith(target, REFUSAL)).toHaveLength(1);
    expect(Storage.prototype.setItem).toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('a malformed or old stored value is ignored and removed', async () => {
    const good = { viewer: 'u1', node: 'leaf-pk', path: PATH, text: REFUSAL, at: Date.now() };
    for (const raw of ['{', 'null', '[]', JSON.stringify({ ...good, text: 7 }), JSON.stringify({ ...good, at: Date.now() - 3 * 60 * 1000 }), JSON.stringify({ ...good, at: Date.now() + 60_000 })]) {
      window.sessionStorage.setItem(KEY, raw);
      const { target } = await newDocument();
      expect(alertsWith(target, REFUSAL), raw).toHaveLength(0);
      await waitForApprove(target);
      expect(window.sessionStorage.getItem(KEY), raw).toBeNull();
      takeDown();
    }
    window.sessionStorage.setItem(KEY, JSON.stringify(good));
    expect(alertsWith((await newDocument()).target, REFUSAL), 'the control: a good value is shown').toHaveLength(1);
  });
});
