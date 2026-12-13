/**
 * portal#3181 / portal#3191: the window in which the approval status is read again after an Approve.
 *
 * #3181: the question card must not show the previous badge there; the loading line stands in its place.
 * #3191: keyboard focus must not sit on <body> there. Both are only visible with the read HELD open.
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
let approvalFails = false;
/** Every POST the page's forms sent, as kit's enhance would: the stub form driver sends none itself, so `post()` stands in for it. */
let posts: string[] = [];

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
  revision = 4; approvalState = 'NOT_APPROVED'; asQuestion = false; questionState = 'ANSWERED_UNCONFIRMED'; canWrite = true; posts = []; approvalFails = false;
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
    if (doc === NODE_APPROVAL_QUERY) {
      if (approvalGate) await approvalGate;
      if (approvalFails) throw new Error('approval read failed');
      return { node: { id: 'leaf-pk', revision, approvalStatus: { state: approvalState, approval: null } } };
    }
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

/** Hold the approval read, deliver `result`, and leave the page in the pending window. */
async function intoWindow(target: HTMLElement, answer: typeof success | ReturnType<typeof refusal> = success) {
  // A fresh object each time: superforms applies one answer object only once, across mounts too.
  const result = structuredClone(answer);
  const { land } = await startHeld(target, result);
  let release!: () => void;
  approvalGate = new Promise<void>((resolve) => (release = resolve));
  await land();
  // Kit's applyAction also hands the answer to the page as its `form` prop, after the reload.
  props.form = result.data;
  await new Promise((r) => setTimeout(r, 20));
  await settle();
  // The window is real: the read is out, so no Approve is offered and no second request can be made.
  expect(approveForm(target)).toBeNull();
  return { release: async () => { approvalGate = null; release(); await new Promise((r) => setTimeout(r, 20)); await settle(); } };
}
const outcomes = [['a success', success], ['a 409 refusal', refusal(409, REFUSAL)]] as const;

describe.each([['node page', false], ['question card', true]])('portal#3191: focus while the status is read again, %s', (_name, card) => {
  beforeEach(() => { asQuestion = card; approvalGate = null; });
  const title = (t: HTMLElement) => (card ? t.querySelector<HTMLElement>('#question-card-title') : t.querySelector<HTMLElement>('h1'))!;

  it.each(outcomes)('after %s it waits on the heading, not on <body>', async (_o, result) => {
    const { target } = await mountPage();
    await intoWindow(target, result);
    expect(document.activeElement).toBe(title(target));
  });

  it('a refusal: the Approve that comes back takes focus from the heading', async () => {
    const { target } = await mountPage();
    const { release } = await intoWindow(target, refusal(409, REFUSAL));
    await release();
    await vi.waitFor(() => expect(document.activeElement).toBe(approveButton(target)));
  });

  it('a success that leaves Approve gone: focus stays on the heading', async () => {
    const { target } = await mountPage();
    const { release } = await intoWindow(target);
    approvalState = 'APPROVED';
    await release();
    expect(approveForm(target)).toBeNull();
    expect(document.activeElement).toBe(title(target));
  });

  it.each(outcomes)('after %s, a reader who moved on during the read keeps their place', async (_o, result) => {
    const other = document.body.appendChild(document.createElement('button'));
    try {
      const { target } = await mountPage();
      const { release } = await intoWindow(target, result);
      other.focus();
      await release();
      expect(document.activeElement).toBe(other);
    } finally {
      other.remove();
    }
  });

  it('a reset from another answer does not pull a reader who moved on back to the heading', async () => {
    const other = document.body.appendChild(document.createElement('button'));
    try {
      const { target } = await mountPage();
      await intoWindow(target);
      other.focus();
      await applyAction({ type: 'success', status: 200, data: {} });
      // Kit's reset leaves <body>; the handoff after the read gives the reader's element back.
      expect(document.activeElement).toBe(document.body);
    } finally {
      other.remove();
    }
  });

  it('a tap on plain text during the write dismisses focus, and it is not parked', async () => {
    const { target } = await mountPage();
    const { land, button } = await startHeld(target, structuredClone(success));
    let release!: () => void;
    approvalGate = new Promise<void>((resolve) => (release = resolve));
    const text = title(target).parentElement!;
    text.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerId: 1 }));
    button.blur();
    text.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
    await land();
    await new Promise((r) => setTimeout(r, 20));
    await settle();
    expect(document.activeElement).toBe(document.body);
    approvalGate = null;
    release();
  });

  it('a reader who left the heading and came back to it is not moved to the returning Approve', async () => {
    const other = document.body.appendChild(document.createElement('button'));
    try {
      const { target } = await mountPage();
      const { release } = await intoWindow(target, refusal(409, REFUSAL));
      other.focus();
      title(target).focus();
      await release();
      await waitForApprove(target);
      expect(document.activeElement).toBe(title(target));
    } finally {
      other.remove();
    }
  });
});

describe('portal#3181: the question card while the status is read again', () => {
  beforeEach(() => { asQuestion = true; approvalGate = null; });
  const block = (t: HTMLElement) => t.querySelector<HTMLElement>('[data-testid=question-approval]')!;
  const badge = (t: HTMLElement) => block(t).querySelector<HTMLElement>('[data-testid=approval-state]');
  const loading = (t: HTMLElement) => block(t).querySelector('[aria-busy=true]');

  it('shows the loading line, not the previous badge, beside the success; the alert node stays', async () => {
    const { target } = await mountPage();
    await waitForApprove(target);
    const alert = block(target).querySelector('[role=alert]');
    expect(badge(target)?.dataset.state).toBe('NOT_APPROVED');
    expect(loading(target)).toBeNull();
    await intoWindow(target);
    expect(block(target).textContent).toContain('Revision 4 approved.');
    expect(badge(target)).toBeNull();
    expect(loading(target)?.textContent).toBe('Loading approval status…');
    expect(block(target).querySelector('[role=alert]')).toBe(alert);
  });

  it('a re-read that fails ends the loading line: the card says the status is unavailable', async () => {
    const { target } = await mountPage();
    const { release } = await intoWindow(target);
    approvalFails = true;
    await release();
    expect(loading(target)).toBeNull();
    expect(badge(target)?.dataset.state).toBe('UNAVAILABLE');
  });

  it.each(['APPROVED', 'NOT_APPROVED'] as const)('the badge then comes from the read (%s), never from the write', async (answer) => {
    const { target } = await mountPage();
    const { release } = await intoWindow(target);
    approvalState = answer;
    await release();
    expect(loading(target)).toBeNull();
    expect(badge(target)?.dataset.state).toBe(answer);
  });
});
