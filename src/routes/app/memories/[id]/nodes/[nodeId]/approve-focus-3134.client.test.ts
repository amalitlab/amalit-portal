/**
 * portal#3134: Approve keeps keyboard focus across its write, on the node page and in the question card.
 *
 * Two things took it: the `disabled` attribute while the request was out (the browser blurs a focused button that
 * becomes disabled), and kit's reset of focus to <body> when a successful result is applied, which the stub's
 * `applyAction` reproduces. A held write (`beginEnhanced`) stands in for a slow one.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, setStubPage } from '$lib/test/stubs/app-stores';
import { applyAction, beginEnhanced, submitEnhanced } from '$lib/test/stubs/app-forms';
import { navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { NODE_BY_ID_QUERY, NODE_QUERY, NODE_REVISIONS_PAGE_QUERY, NODE_APPROVAL_QUERY, QUESTION_BY_REF_QUERY } from '$lib/server/queries';
import { COMMENT_THREADS_QUERY, NODE_COMMENT_SUMMARY_QUERY, SELF_MEMORY_ACCESS_QUERY } from '$lib/server/comments';
import Page from './+page.svelte';
import { load } from './+page.server';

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
/** Held open, the approval read stays pending, as the streamed read does on a slow reload. */
let approvalGate: Promise<void> | null = null;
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
    if (doc === NODE_APPROVAL_QUERY) { if (approvalGate) await approvalGate; } 
    if (doc === NODE_APPROVAL_QUERY) return { node: { id: 'leaf-pk', revision, approvalStatus: { state: approvalState, approval: null } } };
    return { memories: { items: [], total: 0 }, node: null, nodeRevisions: [] };
  });
});
const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); navigationHooks.onInvalidateAll = undefined; resetNavigationCalls(); });

async function settle() { for (let i = 0; i < 10; i++) await tick(); flushSync(); }
const loadData = async () => ({
  ...PARENT,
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
const approveForm = (t: HTMLElement) => t.querySelector<HTMLFormElement>('form[action="?/approveNode"]')!;
const waitForApprove = async (t: HTMLElement) => { await vi.waitFor(() => expect(approveForm(t)).not.toBeNull()); return approveForm(t); };
const alertsWith = (t: HTMLElement, text: string) => [...t.querySelectorAll('[role=alert]')].filter((a) => (a.textContent ?? '').includes(text));

const success = { type: 'success' as const, status: 200, data: { form: { id: 'approveNode', valid: true, posted: true, errors: {}, data: { _kind: 'approveNode', revision: 4 }, message: { type: 'success', text: 'Revision 4 approved.' } } } };
const approveButton = (t: HTMLElement) => t.querySelector<HTMLButtonElement>('[data-testid=approve-revision]')!;
/** Start Approve as a keyboard user does (button focused) and hold the answer; `land` delivers it as kit does. */
async function startHeld(target: HTMLElement, result: { type: 'success' | 'failure'; status: number; data: Record<string, unknown> } = success) {
  const form = await waitForApprove(target);
  const button = approveButton(target);
  button.focus();
  // What the page does when the result is applied: kit resets focus, then the reload brings the node as it is now.
  const finish = await beginEnhanced(form, { update: async () => { await applyAction(result); } });
  // The reload superforms asks for once the result is applied.
  navigationHooks.onInvalidateAll = () => reload();
  await settle();
  return { form, button, land: async () => { await finish(result); await new Promise((r) => setTimeout(r, 0)); await settle(); } };
}

describe.each([['node page', false], ['question card', true]])('portal#3134: Approve keeps focus, %s', (_name, card) => {
  beforeEach(() => { asQuestion = card; approvalGate = null; });
  const title = (t: HTMLElement) => (card ? t.querySelector<HTMLElement>('#question-card-title') : t.querySelector<HTMLElement>('h1'))!;

  it('in flight the button is aria-disabled, not disabled, and keeps focus; a second press sends nothing', async () => {
    const { target } = await mountPage();
    // One activation, one submit; every activation while it is out leaves the count where it was.
    const submits: number[] = [];
    target.addEventListener('submit', (e) => { e.preventDefault(); submits.push(1); });
    await waitForApprove(target);
    approveButton(target).click();
    expect(submits).toEqual([1]);
    const { form, button, land } = await startHeld(target);
    expect(button.disabled).toBe(false);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(document.activeElement).toBe(button);
    expect((await submitEnhanced(form)).cancelled).toBe(true);
    button.click();
    await settle();
    expect(submits).toEqual([1]);
    expect(target.querySelector('[data-testid=approve-revision-status]')?.textContent).toBe('Approving...');
    expect(button.querySelector('[data-testid=approve-revision-pending]:not(.invisible)')?.textContent).toBe('Approving...');
    expect([...target.querySelectorAll('[role=status], [role=alert], [aria-live]')].filter((r) => r.textContent?.includes('Approving'))).toHaveLength(1);
    await land();
    // Once it is over the same press goes through, once (the reload put a new button in its place).
    approveButton(target).click();
    expect(submits).toEqual([1, 1]);
  });

  it('a refused press leaves focus on the button, which names the revision now on screen', async () => {
    const { target } = await mountPage();
    const { land } = await startHeld(target, refusal(409, REFUSAL));
    await land();
    await vi.waitFor(() => expect(document.activeElement).toBe(approveButton(target)));
    expect(approveButton(target).getAttribute('aria-disabled')).toBeNull();
  });

  it('the approval read lands after the write and takes the button away: focus goes to the heading, not to the button that leaves', async () => {
    const { target } = await mountPage();
    const { land } = await startHeld(target);
    let open!: () => void;
    approvalGate = new Promise<void>((resolve) => (open = resolve));
    approvalState = 'APPROVED';
    const done = land();
    await new Promise((r) => setTimeout(r, 20));
    open();
    approvalGate = null;
    await done;
    await vi.waitFor(() => expect(approveForm(target)).toBeNull());
    await vi.waitFor(() => expect(document.activeElement).toBe(title(target)));
  });

  it('the reader opened another node while the write was out: nothing is pulled to the new page', async () => {
    const { target } = await mountPage();
    const { land } = await startHeld(target);
    const here = props.data as { node: { id: string } };
    props.data = { ...(props.data as object), node: { ...here.node, id: 'other-pk' } };
    props.form = null;
    await settle();
    (document.activeElement as HTMLElement | null)?.blur();
    await land();
    await new Promise((r) => setTimeout(r, 20));
    expect(document.activeElement).toBe(document.body);
  });

  it('a refusal whose reload is slow and withdraws Approve for a while: focus ends on the Approve that comes back, not <body>', async () => {
    const { target } = await mountPage();
    const { land } = await startHeld(target, refusal(409, REFUSAL));
    // The re-read of the approval is out for a while, as on a loaded server (QA saw the button go ~900 ms after the press).
    navigationHooks.onInvalidateAll = async () => { await new Promise((r) => setTimeout(r, 40)); await reload(); };
    await land();
    await new Promise((r) => setTimeout(r, 150));
    await settle();
    expect(document.activeElement).toBe(approveButton(target));
  });

  it('a successful press kept the button on the page: focus is still on it after kit resets it', async () => {
    const { target } = await mountPage();
    const { land } = await startHeld(target);
    await land();
    await vi.waitFor(() => expect(document.activeElement).toBe(approveButton(target)));
  });

  it('focus the reader moved to another control while the write ran is theirs after kit resets it', async () => {
    const { target } = await mountPage();
    const other = document.body.appendChild(document.createElement('button'));
    try {
      const { land } = await startHeld(target);
      other.focus();
      await land();
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });
});
