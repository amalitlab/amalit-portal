/**
 * portal#3152: a refused Approve on the Agent's Boot prompt tab stays on screen through the page reload that follows it.
 *
 * The reload delivers a fresh `data.bootApproveForm` through the PAGE STORE, which superForm rebinds from and so clears
 * its message; when the source revision moved too, the keyed tab is also remounted. A test that stubs `invalidateAll`
 * and updates only the `data` prop passes on the broken page, so `reload()` here pushes both
 * (hrn:node:hadronmemory.com:hadron-portal:findings:invalidateall-drops-failed-action-form).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { superValidate } from 'sveltekit-superforms';
import { zod4 } from 'sveltekit-superforms/adapters';
import { bootStartSchema } from './schema';
import { captureUnhandledRejections, mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { page, setStubPage, resetStubPage } from '$lib/test/stubs/app-stores';
import { beginEnhanced, lastRequestSignal, submitEnhanced, submitEnhancedWithResult, resetKitAppliedResults } from '$lib/test/stubs/app-forms';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import type { BootSourceView, CompiledView } from '$lib/server/boot-source';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

const MISMATCH = 'Someone updated the prompt after you opened it, so nothing was approved.';
const DENIED = 'You can’t approve this boot prompt.';
const GONE = 'This node no longer exists, or you no longer have access to it.';

const compiled = (revision: number, over: Partial<CompiledView> = {}): CompiledView => ({
  id: 'c1', urn: 'hrn:node:ada:sys:boot:compiled', memoryId: 'mem-sys', revision, content: `compiled ${revision}`, approvedRevision: 1, pending: true, lint: null, ...over,
});
const view = (c: CompiledView, sourceRevision = 3): BootSourceView => ({
  mode: 'source',
  node: { id: 'n1', urn: 'hrn:node:ada:sys:boot:source', memoryId: 'mem-sys', revision: sourceRevision, content: '# Boot\n', approval: { state: 'NOT_APPROVED', tone: 'neutral', approval: null, canApprove: true } },
  compiled: c,
});

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; resetNavigationCalls(); resetStubPage(); resetKitAppliedResults(); });

async function settle() { for (let i = 0; i < 8; i++) await tick(); flushSync(); }

async function open(first: BootSourceView = view(compiled(5))) {
  setStubPage('http://localhost/app/agents/a', { id: 'a' });
  const load = async (agentId: string, next: BootSourceView, canManageAgent: boolean | null) => ({
    ...(await pageData(agentId, { mentionOnly: false })), canManageAgent, bootSource: next,
    // portal#3238: source-missing with a Start offered renders the start form.
    bootStartForm: await superValidate({}, zod4(bootStartSchema), { id: `bootStart:${agentId}`, errors: false }),
  });
  const data = await load('a', first, true);
  page.update((p) => ({ ...p, data }));
  const props = reactiveProps<Record<string, unknown>>({ data, form: null });
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await settle();
  const root = mounted.target;
  [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Boot prompt')!.click();
  await settle();
  /** What `invalidateAll()` does: a fresh load reaches the page through BOTH the page store and the `data` prop, with no `form`. */
  const reload = async (next: BootSourceView, { agentId = 'a', canManage = true as boolean | null } = {}) => {
    const fresh = await load(agentId, next, canManage);
    page.update((p) => ({ ...p, params: { id: agentId }, form: null, data: fresh }));
    props.data = fresh; props.form = null;
    await settle();
  };
  return { root, props, reload };
}

const approveForm = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action="?/approveBootPrompt"]');
const step = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-boot-step="approve"]');
const hidden = (root: HTMLElement, name: string) => root.querySelector<HTMLInputElement>(`[data-boot-approve] input[name=${name}]`)?.value;
const alerts = (root: HTMLElement, text: string) => [...root.querySelectorAll('[role=alert]')].filter((a) => (a.textContent ?? '').includes(text));
const result = (status: number, text: string, type: 'error' | 'success' = 'error') => ({
  type: (type === 'success' ? 'success' : 'failure') as 'success' | 'failure', status,
  data: { form: { id: 'bootApprove:a', valid: true, posted: true, errors: {}, data: { _kind: 'bootApprove', nodeId: 'c1', revision: 5 }, message: { type, text } } },
});
/** Press Approve and deliver `answer`: kit hands it to the page as its `form` prop as well. */
async function press(root: HTMLElement, props: Record<string, unknown>, answer: ReturnType<typeof result>) {
  await submitEnhancedWithResult(approveForm(root)!, answer, { update: async () => {} });
  props.form = answer.data;
  await settle();
}

describe('portal#3152: the refusal outlasts the reload', () => {
  it.each([
    ['only the compiled revision moved', 3],
    ['the source revision moved too', 4],
  ])('409, %s: still in step 4, once, in the alert region that already held it', async (_n, sourceRevision) => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    const region = alerts(step(root)!, MISMATCH)[0];
    expect(region).toBeDefined();
    await reload(view(compiled(6), sourceRevision));
    expect(alerts(root, MISMATCH)).toEqual([region]);
    expect(step(root)!.contains(region)).toBe(true);
    // Nothing claims success, and the button names the revision now on screen, unsent.
    expect(step(root)!.textContent).toContain('Revision 6 is ready but not approved');
    expect(step(root)!.textContent).not.toContain('Revision 5 approved');
    expect(hidden(root, 'revision')).toBe('6');
    // A later Refresh does not erase it either.
    await reload(view(compiled(7), sourceRevision));
    expect(alerts(root, MISMATCH)).toHaveLength(1);
  });

  it('a new source revision still re-reads the source lint', async () => {
    const urls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (url: string) => { urls.push(String(url)); return { ok: true, json: async () => ({ id: 'n1', revision: 3, page: { items: [], total: 0, nextCursor: null } }) }; }));
    try {
      const { reload } = await open();
      const lintReads = () => urls.filter((u) => u.includes('/boot-source/lint')).length;
      const before = lintReads();
      expect(before).toBeGreaterThan(0);
      await reload(view(compiled(5), 4));
      expect(lintReads()).toBe(before + 1);
    } finally { vi.unstubAllGlobals(); }
  });

  it.each([
    ['compiled-only', { mode: 'compiled-only', compiled: compiled(6) } as unknown as BootSourceView],
    ['source-unreadable', { mode: 'source-unreadable' } as unknown as BootSourceView],
    ['unknown', { mode: 'unknown' } as unknown as BootSourceView],
  ])('409, then the reload leaves source mode (%s): still shown, once', async (_n, next) => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(next);
    expect(step(root)).toBeNull();
    expect(alerts(root, MISMATCH)).toHaveLength(1);
    expect(approveForm(root)).toBeNull();
  });

  it.each([[403, DENIED], [404, GONE]])('a %s refusal is kept through a later reload, and no Approve is offered to someone who can no longer manage', async (status, text) => {
    const { root, props, reload } = await open();
    await press(root, props, result(status, text));
    await reload(view(compiled(5)), { canManage: false });
    expect(alerts(root, text)).toHaveLength(1);
    expect(approveForm(root)).toBeNull();
  });

  it('is cleared when the next press starts, and a success then shows only the success', async () => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(view(compiled(6)));
    const land = await beginEnhanced(approveForm(root)!);
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    const ok = result(200, 'Revision 6 approved.', 'success');
    await land(ok);
    props.form = ok.data;
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    expect(step(root)!.textContent).toContain('Revision 6 approved.');
  });

  it('is hidden once a read shows the current revision approved, and does not come back with the next revision', async () => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(view(compiled(6, { pending: false, approvedRevision: 6 })));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    await reload(view(compiled(7, { approvedRevision: 6 })));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
  });

  it('is not carried to another Agent, and not restored on return', async () => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload(view(compiled(5)), { agentId: 'b' });
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    await reload(view(compiled(5)));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
  });

  it('an answer that arrives after the reader left is not shown, there or on return', async () => {
    const { root, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(view(compiled(5)), { agentId: 'b' });
    await land(result(409, MISMATCH));
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(0);
    await reload(view(compiled(5)));
    expect(alerts(root, MISMATCH)).toHaveLength(0);
  });

  it('a second press while the first is held is cancelled, and one refusal is shown', async () => {
    const { root, props } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    expect((await submitEnhanced(approveForm(root)!)).cancelled).toBe(true);
    const refused = result(409, MISMATCH);
    await land(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(1);
  });

  it('a reload that fails leaves the refusal up and nothing unhandled', async () => {
    const { root, props } = await open();
    navigationHooks.onInvalidateAll = () => Promise.reject(new Error('reload failed'));
    const unhandled = await captureUnhandledRejections(() => press(root, props, result(409, MISMATCH)));
    expect(alerts(root, MISMATCH)).toHaveLength(1);
    expect(unhandled).toEqual([]);
  });

  const tabButton = (root: HTMLElement, name: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === name)!;
  async function goTo(root: HTMLElement, name: string) { tabButton(root, name).click(); await settle(); }

  it.each([[409, MISMATCH], [403, DENIED], [404, GONE]])('a %s refusal is not carried to another tab, and not restored on return', async (status, text) => {
    const { root, props } = await open();
    await press(root, props, result(status, text));
    await goTo(root, 'Profile');
    expect(alerts(root, text)).toHaveLength(0);
    await goTo(root, 'Boot prompt');
    expect(root.textContent).not.toContain(text);
  });

  it.each(['source', 'compiled-only'])('is dropped by an approved read in %s mode', async (mode) => {
    const { root, props, reload } = await open();
    await press(root, props, result(409, MISMATCH));
    await reload({ ...view(compiled(6, { pending: false, approvedRevision: 6 })), mode } as BootSourceView);
    expect(root.textContent).not.toContain(MISMATCH);
  });

  it('an answer to Agent a that arrives after a, b, a again is not shown', async () => {
    const { root, reload } = await open();
    const form = approveForm(root)!;
    const land = await beginEnhanced(form);
    await reload(view(compiled(5)), { agentId: 'b' });
    await reload(view(compiled(5)));
    // The old answer is delivered as kit would: not at all if the request was aborted.
    await land(result(409, MISMATCH));
    await settle();
    expect(root.textContent).not.toContain(MISMATCH);
  });

  it('one request per press: none from a second press while it is out, none from the refusal or the reload', async () => {
    const { root, props, reload } = await open();
    const posts: string[] = [];
    let answer: ((r: ReturnType<typeof result>) => Promise<void>) | undefined;
    const post = (url: string, body?: FormData) => posts.push(`${String(url).split('?/')[1]} ${body?.get('nodeId')}@${body?.get('revision')}`);
    // A POST the page's own code made, outside a form submit, counts too.
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') post(url, init.body as FormData | undefined);
      return { ok: false, json: async () => ({}) };
    }));
    // What kit does with a submit: run the callback and, unless it cancelled, send the request.
    const kit = async (event: Event) => {
      event.preventDefault();
      const form = event.target as HTMLFormElement;
      let cancelled = false;
      let body: FormData | undefined;
      const land = await beginEnhanced(form, { onCancel: () => (cancelled = true), onSend: (sent) => (body = sent) });
      if (cancelled) return;
      answer = land;
      post(form.getAttribute('action')!, body);
    };
    document.addEventListener('submit', kit);
    const requestSubmit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(function (this: HTMLFormElement) {
      this.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    try {
      approveForm(root)!.requestSubmit();
      await settle();
      approveForm(root)!.requestSubmit();
      await settle();
      expect(posts).toEqual(['approveBootPrompt c1@5']);
      // The page's own `invalidateAll` is what brings revision 6 in.
      let reloaded: Promise<void> | undefined;
      navigationHooks.onInvalidateAll = () => (reloaded = reload(view(compiled(6))));
      const refused = result(409, MISMATCH);
      await answer!(refused);
      props.form = refused.data;
      await settle();
      expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
      await reloaded;
      props.form = null;
      await settle();
      expect(posts).toHaveLength(1);
      approveForm(root)!.requestSubmit();
      await settle();
      expect(posts).toEqual(['approveBootPrompt c1@5', 'approveBootPrompt c1@6']);
    } finally { document.removeEventListener('submit', kit); requestSubmit.mockRestore(); vi.unstubAllGlobals(); }
  });

  it.each([
    ['a 409', result(409, MISMATCH), MISMATCH],
    ['a 403', result(403, DENIED), DENIED],
    ['a 404', result(404, GONE), GONE],
    ['a success', result(200, 'Revision 5 approved.', 'success'), 'Revision 5 approved.'],
  ])('%s that arrives while the tab is hidden is not there on return, and the page still reloads', async (_n, late, text) => {
    const { root } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await goTo(root, 'Profile');
    await land(late);
    await settle();
    expect(tabButton(root, 'Profile').getAttribute('aria-selected')).toBe('true');
    await goTo(root, 'Boot prompt');
    expect(root.textContent).not.toContain(text);
    // Whatever the server did with the press, the panel reads it back.
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(false);
  });

  it('a refusal that arrives after the reader came back to the tab is shown', async () => {
    const { root, props } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await goTo(root, 'Profile');
    await goTo(root, 'Boot prompt');
    const refused = result(403, DENIED);
    await land(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, DENIED)).toHaveLength(1);
  });

  it('after a press that was left, the next press shows its own refusal', async () => {
    const { root, props } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await goTo(root, 'Profile');
    await land(result(409, MISMATCH));
    await goTo(root, 'Boot prompt');
    await press(root, props, result(403, DENIED));
    expect(alerts(root, DENIED)).toHaveLength(1);
  });
});

/**
 * portal#3182: a press still out when the tab leaves source mode. The Approve form belongs to the page, so the answer
 * is read when it arrives, and the refusal or the approved state shows where the reader now is.
 */
describe('portal#3182: a held Approve answer outlasts a change of source mode', () => {
  const compileForm = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action="?/compileBootPrompt"]');
  const unreadable = { mode: 'source-unreadable' } as unknown as BootSourceView;
  const compiledOnly = { mode: 'compiled-only', compiled: compiled(5) } as unknown as BootSourceView;

  it.each([
    ['409', 409, MISMATCH, 1],
    ['403', 403, DENIED, 0],
    ['404', 404, GONE, 0],
  ])('a %s that arrives after the mode left source is shown once, with the reload only for a 409', async (_n, status, text, reloads) => {
    const { root, props, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(unreadable);
    expect(approveForm(root)).toBeNull();
    const refused = result(status, text);
    await land(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, text)).toHaveLength(1);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(reloads);
  });

  it('a refusal that arrives in compiled-only mode is shown there', async () => {
    const { root, props, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(compiledOnly);
    const refused = result(409, MISMATCH);
    await land(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, MISMATCH)).toHaveLength(1);
  });

  it('a success that arrives after the mode left source reloads, and the approved state shows on return', async () => {
    const { root, props, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(unreadable);
    const ok = result(200, 'Revision 5 approved.', 'success');
    await land(ok);
    props.form = ok.data;
    await settle();
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
    expect(root.textContent).not.toContain(MISMATCH);
    await reload(view(compiled(5, { pending: false, approvedRevision: 5 })));
    expect(step(root)!.textContent).toContain('Revision 5 is approved.');
    expect(approveForm(root)).toBeNull();
  });

  it('a late refusal is never resubmitted: no request follows it, and the next press names the revision on screen', async () => {
    const { root, props, reload } = await open();
    const posts: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') posts.push(String((init.body as FormData).get('revision')));
      return { ok: false, json: async () => ({}) };
    }));
    try {
      const land = await beginEnhanced(approveForm(root)!);
      await reload(unreadable);
      const refused = result(409, MISMATCH);
      await land(refused);
      props.form = refused.data;
      await settle();
      await reload(view(compiled(6)));
      expect(posts).toEqual([]);
      expect(hidden(root, 'revision')).toBe('6');
      expect(alerts(root, MISMATCH)).toHaveLength(1);
    } finally { vi.unstubAllGlobals(); }
  });

  it('a press made before the reader left for another Agent has no answer applied, even after the mode left source', async () => {
    const { root, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(unreadable);
    await reload(view(compiled(5)), { agentId: 'b' });
    await land(result(409, MISMATCH));
    await settle();
    expect(root.textContent).not.toContain(MISMATCH);
  });

  it('a late Compile answer is not shown as the result of the next visit to source mode', async () => {
    const { root, props, reload } = await open();
    const land = await beginEnhanced(compileForm(root)!);
    await reload(unreadable);
    await reload(view(compiled(5)));
    const done = { type: 'success' as const, status: 200, data: { form: { id: 'bootCompile:a', valid: true, posted: true, errors: {}, data: { _kind: 'bootCompile' }, message: { type: 'success', text: 'Compiled revision 9.' } } } };
    await land(done);
    props.form = done.data;
    await settle();
    expect(root.textContent).not.toContain('Compiled revision 9.');
  });

  it('an Approve whose POST got no answer after the mode left source says so once, where the reader is', async () => {
    const { root, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(unreadable);
    await land({ type: 'error', status: 500, error: { message: 'boom' } } as never);
    await settle();
    expect(alerts(root, 'the revision was approved')).toHaveLength(1);
  });

  it('leaving the Agent aborts the request and neither applies nor reloads its answer', async () => {
    const { root, reload } = await open();
    const form = approveForm(root)!;
    const land = await beginEnhanced(form);
    const signal = lastRequestSignal(form);
    await reload(view(compiled(5)), { agentId: 'b' });
    expect(signal.aborted).toBe(true);
    await land(result(409, MISMATCH));
    await settle();
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(0);
  });

  it('Approve stays disabled, and a second press is cancelled, when the tab returns to source mode with the first press out', async () => {
    const { root, props, reload } = await open();
    const first = await beginEnhanced(approveForm(root)!);
    await reload(unreadable);
    await reload(view(compiled(5)));
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(true);
    expect((await submitEnhanced(approveForm(root)!)).cancelled).toBe(true);
    // The first press's refusal is the only outcome, and it re-enables Approve.
    const refused = result(403, DENIED);
    await first(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, DENIED)).toHaveLength(1);
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(false);
  });

  it('Approve is usable again after a press whose POST got no answer', async () => {
    const { root } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await land({ type: 'error', status: 500, error: { message: 'boom' } } as never);
    await settle();
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(false);
  });

  it('Approve stays locked while the refresh after a success is still out, and unlocks when it ends', async () => {
    const { root, props, reload } = await open();
    let release!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (release = r));
    const land = await beginEnhanced(approveForm(root)!);
    const ok = result(200, 'Revision 5 approved.', 'success');
    const answered = land(ok);
    await settle();
    // The tab leaves source mode and returns while the old revision is still displayed.
    await reload(unreadable);
    await reload(view(compiled(5)));
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(true);
    expect((await submitEnhanced(approveForm(root)!)).cancelled).toBe(true);
    release();
    await answered;
    props.form = ok.data;
    await settle();
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(false);
  });

  it('the next press after a refusal and a reload sends the revision now on screen, once', async () => {
    const { root, props, reload } = await open();
    const first = await beginEnhanced(approveForm(root)!);
    await reload(unreadable);
    const refused = result(409, MISMATCH);
    await first(refused);
    props.form = refused.data;
    await reload(view(compiled(6)));
    const sent: string[] = [];
    await beginEnhanced(approveForm(root)!, { onSend: (b) => sent.push(`${b.get('nodeId')}@${b.get('revision')}`) });
    expect(sent).toEqual(['c1@6']);
  });

  const goTab = async (root: HTMLElement, name: string) => { [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === name)!.click(); await settle(); };
  const btn = (root: HTMLElement) => approveForm(root)!.querySelector('button')!;

  it('Approve stays locked while the reload after a 409 is still out, and unlocks when it ends', async () => {
    const { root, props, reload } = await open();
    let release!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (release = r));
    const land = await beginEnhanced(approveForm(root)!);
    const refused = result(409, MISMATCH);
    const answered = land(refused);
    props.form = refused.data;
    await settle();
    await reload(unreadable);
    await reload(view(compiled(5)));
    expect(btn(root).disabled).toBe(true);
    release();
    await answered;
    await settle();
    expect(btn(root).disabled).toBe(false);
  });

  it('Approve stays locked while the reload after a hidden-tab answer is still out, and unlocks when it ends', async () => {
    const { root } = await open();
    let release!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (release = r));
    const land = await beginEnhanced(approveForm(root)!);
    await goTab(root, 'Profile');
    const answered = land(result(409, MISMATCH));
    await settle();
    await goTab(root, 'Boot prompt');
    expect(btn(root).disabled).toBe(true);
    release();
    await answered;
    await settle();
    expect(btn(root).disabled).toBe(false);
  });

  it('a press still out survives a reload in which the loader returns no boot source, and its refusal is shown', async () => {
    const { root, props, reload } = await open();
    const land = await beginEnhanced(approveForm(root)!);
    await reload(undefined as unknown as BootSourceView);
    await reload(view(compiled(5)));
    const refused = result(403, DENIED);
    await land(refused);
    props.form = refused.data;
    await settle();
    expect(alerts(root, DENIED)).toHaveLength(1);
  });
});

/**
 * portal#3235: a reload that answers 200 with a body that does not parse leaves SvelteKit's `invalidateAll()` unsettled
 * for good (kit's `load_data` throws inside a `new Promise(async …)` executor), so nothing that awaits it ever runs.
 * The never-settling promise below is that. The lock must then follow what the panel reads.
 */
describe('portal#3235: a reload that never settles does not keep Approve locked once the panel is re-read', () => {
  const hung = () => new Promise<void>(() => {});
  const btn = (root: HTMLElement) => approveForm(root)!.querySelector('button')!;
  const tabTo = async (root: HTMLElement, name: string) => { [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === name)!.click(); await settle(); };
  const OK = () => result(200, 'Revision 5 approved.', 'success');
  const approved5 = view(compiled(5, { pending: false, approvedRevision: 5 }));
  const next6 = view(compiled(6, { approvedRevision: 5 }));
  /** Press and let `answer` land; its handler is not awaited, because superforms awaits the reload that never settles. */
  async function pressAndHang(root: HTMLElement, props: Record<string, unknown>, answer: ReturnType<typeof result>) {
    navigationHooks.onInvalidateAll = hung;
    const land = await beginEnhanced(approveForm(root)!);
    void land(answer);
    if (answer.type === 'failure') props.form = answer.data;
    await settle();
  }
  /** The next press: what kit would send, and whether superforms cancelled it. */
  async function nextPress(root: HTMLElement) {
    const sent: string[] = [];
    let cancelled = false;
    await beginEnhanced(approveForm(root)!, { onCancel: () => (cancelled = true), onSend: (b) => sent.push(`${b.get('nodeId')}@${b.get('revision')}`) });
    return cancelled ? [] : sent;
  }

  it('after a success: the re-read shows it approved, and the next revision can be approved', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, OK());
    expect(btn(root).disabled).toBe(true);
    await reload(approved5);
    expect(approveForm(root)).toBeNull();
    await reload(next6);
    expect(btn(root).disabled).toBe(false);
    expect(btn(root).textContent?.trim()).toBe('Approve');
    expect(root.textContent).not.toContain('Revision 5 approved.');
    expect(await nextPress(root)).toEqual(['c1@6']);
  });

  it('after a success: a re-read that goes straight to a newer pending revision keeps the same form usable', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, OK());
    const form = approveForm(root);
    await reload(next6);
    // The form element was never replaced, so superforms still counts the first press as submitting.
    expect(approveForm(root)).toBe(form);
    expect(btn(root).disabled).toBe(false);
    expect(await nextPress(root)).toEqual(['c1@6']);
  });

  it('after a 409: the re-read unlocks it, and the next press names the revision on screen', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, result(409, MISMATCH));
    expect(btn(root).disabled).toBe(true);
    await reload(next6);
    expect(btn(root).disabled).toBe(false);
    expect(btn(root).textContent?.trim()).toBe('Approve');
    expect(alerts(root, MISMATCH)).toHaveLength(1);
    expect(navigationCalls.filter((c) => c.fn === 'invalidateAll')).toHaveLength(1);
    expect(await nextPress(root)).toEqual(['c1@6']);
  });

  it('after an answer that arrived while the tab was hidden', async () => {
    const { root, reload } = await open();
    navigationHooks.onInvalidateAll = hung;
    const land = await beginEnhanced(approveForm(root)!);
    await tabTo(root, 'Profile');
    void land(result(409, MISMATCH));
    await settle();
    await tabTo(root, 'Boot prompt');
    expect(btn(root).disabled).toBe(true);
    await reload(next6);
    expect(btn(root).disabled).toBe(false);
    expect(await nextPress(root)).toEqual(['c1@6']);
  });

  it('a Refresh that completes unlocks it even when the revision on screen is the same', async () => {
    const { root, reload } = await open();
    navigationHooks.onInvalidateAll = hung;
    const land = await beginEnhanced(approveForm(root)!);
    await tabTo(root, 'Profile');
    void land(result(403, DENIED));
    await settle();
    await tabTo(root, 'Boot prompt');
    let reloaded: Promise<void> | undefined;
    navigationHooks.onInvalidateAll = () => (reloaded = reload(view(compiled(5))));
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Refresh')!.click();
    await reloaded;
    await settle();
    expect(btn(root).disabled).toBe(false);
    expect(await nextPress(root)).toEqual(['c1@5']);
  });

  it('a read that arrives while the answer is still out does not unlock it, by Refresh or otherwise', async () => {
    const { root, reload } = await open();
    await beginEnhanced(approveForm(root)!);
    await reload(next6);
    let reloaded: Promise<void> | undefined;
    navigationHooks.onInvalidateAll = () => (reloaded = reload(next6));
    [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Refresh')!.click();
    await reloaded;
    await settle();
    expect(btn(root).disabled).toBe(true);
    expect(await nextPress(root)).toEqual([]);
  });

  const clickRefresh = (root: HTMLElement) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Refresh')!.click();

  it('a Refresh that finishes late does not unlock a later press', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, result(409, MISMATCH));
    let finishRefresh!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (finishRefresh = r));
    clickRefresh(root);
    await settle();
    // Another read releases the first press, and the next one is answered while the Refresh is still out.
    await reload(next6);
    await pressAndHang(root, props, result(409, MISMATCH));
    finishRefresh();
    await settle();
    expect(btn(root).disabled).toBe(true);
    expect(await nextPress(root)).toEqual([]);
  });

  // portal#3256: Refresh gives up waiting after 15 s. That is not a read, so it releases nothing.
  it('a Refresh that only timed out releases nothing; a slow one that then completes does', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, result(409, MISMATCH));
    let finishRefresh!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (finishRefresh = r));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      clickRefresh(root);
      await vi.advanceTimersByTimeAsync(15_000);
      await settle();
      expect(btn(root).disabled).toBe(true);
      await reload(view(compiled(5)));
      finishRefresh();
      await vi.advanceTimersByTimeAsync(0);
      await settle();
      expect(btn(root).disabled).toBe(false);
    } finally { vi.useRealTimers(); }
  });

  // portal#3256: kit resolves a superseded `invalidateAll()` without delivering a load.
  it('an older Refresh that settles late releases nothing while a newer one is out', async () => {
    const { root, props } = await open();
    await pressAndHang(root, props, result(409, MISMATCH));
    const finish: (() => void)[] = [];
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => finish.push(r));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      clickRefresh(root);
      await vi.advanceTimersByTimeAsync(15_000);
      await settle();
      clickRefresh(root);
      await settle();
      finish[0]();
      await vi.advanceTimersByTimeAsync(0);
      await settle();
      expect(btn(root).disabled).toBe(true);
    } finally { vi.useRealTimers(); }
  });

  // portal#3256 review: kit also resolves a Refresh that another reload superseded, and a torn-down panel's Refresh still
  // ends. Neither brought anything to read, so the promise releases nothing; an arriving read does.
  it('a Refresh that ends without a load releases nothing; the read that then arrives does', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, result(409, MISMATCH));
    navigationHooks.onInvalidateAll = undefined;
    clickRefresh(root);
    await settle();
    expect(btn(root).disabled).toBe(true);
    await reload(view(compiled(5)));
    expect(btn(root).disabled).toBe(false);
  });

  it('after a success whose own refresh hung, a Refresh that reads the same revision unlocks it', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, OK());
    let reloaded: Promise<void> | undefined;
    navigationHooks.onInvalidateAll = () => (reloaded = reload(view(compiled(5))));
    clickRefresh(root);
    await reloaded;
    await settle();
    expect(btn(root).disabled).toBe(false);
  });

  it('a Refresh that began before the answer does not unlock it when it finishes', async () => {
    const { root, props } = await open();
    let finishRefresh!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (finishRefresh = r));
    const land = await beginEnhanced(approveForm(root)!);
    clickRefresh(root);
    await settle();
    navigationHooks.onInvalidateAll = hung;
    const refused = result(409, MISMATCH);
    void land(refused);
    props.form = refused.data;
    await settle();
    finishRefresh();
    await settle();
    expect(btn(root).disabled).toBe(true);
  });

  it('an earlier success whose refresh settles late does not unlock a later answered press', async () => {
    const { root, props, reload } = await open();
    let settleFirst!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (settleFirst = r));
    const first = await beginEnhanced(approveForm(root)!);
    void first(OK());
    await settle();
    await reload(next6);
    await pressAndHang(root, props, result(200, 'Revision 6 approved.', 'success'));
    settleFirst();
    await settle();
    expect(btn(root).disabled).toBe(true);
    expect(await nextPress(root)).toEqual([]);
  });

  it('after the answer, a read of the same revision still pending keeps it locked', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, OK());
    await reload(view(compiled(5)));
    expect(btn(root).disabled).toBe(true);
  });

  it.each([
    ['nothing pending at the same revision', compiled(5, { pending: false })],
    ['another compiled node at the same revision', compiled(5, { id: 'c2' })],
  ])('after the answer, a read showing %s unlocks it', async (_n, next) => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, OK());
    await reload(view(next));
    // A pending read brings the button back; one with nothing pending removes the panel, so show the same form again.
    if (!next.pending) await reload(view(compiled(5)));
    expect(btn(root).disabled).toBe(false);
  });

  it('a reload that settles late does not unlock the next press', async () => {
    const { root, props, reload } = await open();
    let settleFirst!: () => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((r) => (settleFirst = r));
    const first = await beginEnhanced(approveForm(root)!);
    const refused = result(409, MISMATCH);
    void first(refused);
    props.form = refused.data;
    await settle();
    await reload(next6);
    await beginEnhanced(approveForm(root)!);
    settleFirst();
    await settle();
    expect(btn(root).disabled).toBe(true);
    expect(await nextPress(root)).toEqual([]);
  });

  it('the press after a hung 409 unlocks on its own reload as usual', async () => {
    const { root, props, reload } = await open();
    await pressAndHang(root, props, result(409, MISMATCH));
    await reload(next6);
    navigationHooks.onInvalidateAll = undefined;
    const land = await beginEnhanced(approveForm(root)!);
    const ok = result(200, 'Revision 6 approved.', 'success');
    await land(ok);
    props.form = ok.data;
    await settle();
    expect(btn(root).disabled).toBe(false);
  });
});

/**
 * portal#3238: the read-back after an Approve answer can fail. It is shown on the tab, with a retry that only re-reads.
 * SvelteKit 2.55 rarely rejects `invalidateAll()` (a failed data request replaces the page), but it never settles when
 * the answer does not parse (portal#3235), so both a rejection and a read that does not arrive are pinned.
 */
describe('portal#3238: a failed read-back after an Approve answer is shown, with a retry', () => {
  const FAILED = 'The refresh after your Approve didn’t complete, so this tab may be out of date.';
  const hung = () => new Promise<void>(() => {});
  const rejected = () => Promise.reject(new Error('read-back failed'));
  const unreadable = { mode: 'source-unreadable' } as unknown as BootSourceView;
  const compiledOnly = { mode: 'compiled-only', compiled: compiled(5) } as unknown as BootSourceView;
  const unknown = { mode: 'unknown' } as unknown as BootSourceView;
  const tabTo = async (root: HTMLElement, name: string) => { [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === name)!.click(); await settle(); };
  const notice = (root: HTMLElement) => alerts(root, FAILED);
  /** The next read-back brings `next`; await the returned function to see it land. */
  function readBackReturns(page: Opened, next: BootSourceView) {
    let landed: Promise<void> | undefined;
    navigationHooks.onInvalidateAll = () => (landed = page.reload(next));
    return async () => { await landed; await settle(); };
  }
  const retry = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-boot-readback] button');
  const reads = () => navigationCalls.filter((c) => c.fn === 'invalidateAll').length;
  afterEach(() => { vi.useRealTimers(); });
  const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const elapse = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await settle(); };

  type Opened = Awaited<ReturnType<typeof open>>;
  /** Press, leave the tab, let the answer land there, and come back. */
  async function hiddenAnswer({ root }: Opened, answer = result(409, MISMATCH)) {
    const land = await beginEnhanced(approveForm(root)!);
    await tabTo(root, 'Profile');
    void land(answer);
    await settle();
    await tabTo(root, 'Boot prompt');
  }
  /** A 409 answered while the reader is on the tab. */
  async function shownConflict({ root, props }: Opened) {
    const land = await beginEnhanced(approveForm(root)!);
    const refused = result(409, MISMATCH);
    void land(refused);
    props.form = refused.data;
    await settle();
  }

  it.each([
    ['an answer read in a hidden tab', hiddenAnswer],
    ['a 409', shownConflict],
  ])('%s: a rejected read-back is shown once, with a retry', async (_n, answer) => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    const unhandled = await captureUnhandledRejections(() => answer(page));
    expect(notice(page.root)).toHaveLength(1);
    expect(retry(page.root)?.textContent?.trim()).toBe('Try again');
    expect(retry(page.root)?.type).toBe('button');
    expect(retry(page.root)?.closest('form')).toBeNull();
    expect(unhandled).toEqual([]);
    // Approve still names the revision on screen.
    expect(hidden(page.root, 'revision')).toBe('5');
  });

  it.each([
    ['an answer read in a hidden tab', hiddenAnswer],
    ['a 409', shownConflict],
  ])('%s: a read-back that never settles is shown after a while', async (_n, answer) => {
    const page = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await answer(page);
    await elapse(14_000);
    expect(notice(page.root)).toHaveLength(0);
    await elapse(1_000);
    expect(notice(page.root)).toHaveLength(1);
  });

  it('keeps the 409 refusal beside it', async () => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    await shownConflict(page);
    expect(alerts(page.root, MISMATCH)).toHaveLength(1);
    expect(notice(page.root)).toHaveLength(1);
  });

  it('a read-back that brings the panel back shows nothing, then or later', async () => {
    const page = await open();
    fakeTimers();
    const landed = readBackReturns(page, view(compiled(5, { pending: false, approvedRevision: 5 })));
    await hiddenAnswer(page, result(200, 'Revision 5 approved.', 'success'));
    await landed();
    await elapse(60_000);
    expect(notice(page.root)).toHaveLength(0);
  });

  it('the retry only re-reads: one read per press of it, and no form is submitted', async () => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    await shownConflict(page);
    const submits: Event[] = [];
    page.root.addEventListener('submit', (e) => submits.push(e), true);
    const before = reads();
    navigationHooks.onInvalidateAll = hung;
    retry(page.root)!.focus();
    retry(page.root)!.click();
    await settle();
    // While it is out the button stays, focused, and a second activation starts nothing.
    expect(retry(page.root)!.getAttribute('aria-disabled')).toBe('true');
    expect(retry(page.root)!.textContent?.trim()).toBe('Trying again…');
    expect(document.activeElement).toBe(retry(page.root));
    retry(page.root)!.click();
    await settle();
    expect(reads()).toBe(before + 1);
    expect(submits).toEqual([]);
    expect(notice(page.root)).toHaveLength(1);
  });

  it.each([['rejects', rejected], ['never settles', hung]])('a retry whose read %s leaves it shown and can be pressed again', async (_n, next) => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    await shownConflict(page);
    fakeTimers();
    navigationHooks.onInvalidateAll = next;
    retry(page.root)!.click();
    await settle();
    await elapse(15_000);
    expect(notice(page.root)).toHaveLength(1);
    expect(retry(page.root)!.getAttribute('aria-disabled')).toBe('false');
    const before = reads();
    retry(page.root)!.click();
    await settle();
    expect(reads()).toBe(before + 1);
  });

  it.each([
    ['source', view(compiled(6))],
    ['compiled-only', compiledOnly],
    ['source-unreadable', unreadable],
  ])('a retry that brings back %s clears it and leaves focus on the tab', async (_n, next) => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    await shownConflict(page);
    const landed = readBackReturns(page, next);
    retry(page.root)!.focus();
    retry(page.root)!.click();
    await landed();
    expect(notice(page.root)).toHaveLength(0);
    expect((document.activeElement as HTMLElement).hasAttribute('data-boot-panel')).toBe(true);
  });

  it.each([
    ['compiled-only', compiledOnly],
    ['source-unreadable', unreadable],
    ['unknown', unknown],
  ])('the retry is there when the tab has left source mode (%s)', async (_n, next) => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    const land = await beginEnhanced(approveForm(page.root)!);
    await tabTo(page.root, 'Profile');
    await page.reload(next);
    void land(result(409, MISMATCH));
    await settle();
    await tabTo(page.root, 'Boot prompt');
    expect(notice(page.root)).toHaveLength(1);
    expect(retry(page.root)).not.toBeNull();
  });

  it.each([
    ['nothing loaded', unknown],
    ['the compiled prompt unread', { ...view(compiled(5)), compiled: null } as BootSourceView],
    ['the seed of a missing source unread', { mode: 'source-missing', compiled: null, canStart: true } as BootSourceView],
  ])('a read-back that answers with %s is still a failed one', async (_n, next) => {
    const page = await open();
    const landed = readBackReturns(page, next);
    await hiddenAnswer(page);
    await landed();
    expect(notice(page.root)).toHaveLength(1);
    await page.reload(view(compiled(6)));
    expect(notice(page.root)).toHaveLength(0);
  });

  it('a later read clears it, after a read that was only slow', async () => {
    const page = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await hiddenAnswer(page);
    await elapse(15_000);
    expect(notice(page.root)).toHaveLength(1);
    await page.reload(view(compiled(6)));
    expect(notice(page.root)).toHaveLength(0);
  });

  it('never appears on another Agent, nor on the way back', async () => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    await shownConflict(page);
    await page.reload(view(compiled(5)), { agentId: 'b' });
    await tabTo(page.root, 'Boot prompt');
    expect(notice(page.root)).toHaveLength(0);
    await page.reload(view(compiled(5)));
    await tabTo(page.root, 'Boot prompt');
    expect(notice(page.root)).toHaveLength(0);
  });

  it('a read-back still out when the reader leaves the Agent says nothing on the next one', async () => {
    const page = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await hiddenAnswer(page);
    await page.reload(view(compiled(5)), { agentId: 'b' });
    await tabTo(page.root, 'Boot prompt');
    await elapse(60_000);
    expect(notice(page.root)).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('the page going away leaves no timer behind', async () => {
    const page = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await hiddenAnswer(page);
    expect(vi.getTimerCount()).toBe(1);
    mounted!.unmount();
    mounted = null;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an unread boot prompt with no read-back due says nothing, before or after one', async () => {
    const page = await open();
    await page.reload(unknown);
    expect(notice(page.root)).toHaveLength(0);
    await page.reload(view(compiled(5)));
    const landed = readBackReturns(page, view(compiled(6)));
    await hiddenAnswer(page);
    await landed();
    await page.reload(unknown);
    expect(notice(page.root)).toHaveLength(0);
  });

  it('an older read-back that rejects late does not bring the notice back', async () => {
    const page = await open();
    fakeTimers();
    let rejectFirst!: (e: Error) => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((_r, reject) => (rejectFirst = reject));
    await hiddenAnswer(page);
    await elapse(15_000);
    const landed = readBackReturns(page, view(compiled(6)));
    retry(page.root)!.click();
    await landed();
    expect(notice(page.root)).toHaveLength(0);
    rejectFirst(new Error('late'));
    await settle();
    expect(notice(page.root)).toHaveLength(0);
  });

  it('an older read-back that rejects while the retry is out leaves the retry running', async () => {
    const page = await open();
    fakeTimers();
    let rejectFirst!: (e: Error) => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((_r, no) => (rejectFirst = no));
    await hiddenAnswer(page);
    await elapse(15_000);
    navigationHooks.onInvalidateAll = hung;
    retry(page.root)!.click();
    await settle();
    rejectFirst(new Error('late'));
    await settle();
    expect(retry(page.root)!.getAttribute('aria-disabled')).toBe('true');
  });

  it('a retry that succeeds unlocks an Approve still held by a read-back that never settled', async () => {
    const page = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await shownConflict(page);
    await elapse(15_000);
    const btn = () => approveForm(page.root)!.querySelector('button')!;
    expect(btn().disabled).toBe(true);
    const landed = readBackReturns(page, view(compiled(5)));
    retry(page.root)!.click();
    await landed();
    expect(btn().disabled).toBe(false);
  });

  it('clearing it does not take focus from where the reader has gone', async () => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    await shownConflict(page);
    const link = page.root.querySelector<HTMLAnchorElement>('[data-boot-edit]')!;
    link.focus();
    await page.reload(view(compiled(6)));
    expect(notice(page.root)).toHaveLength(0);
    expect(document.activeElement).toBe(link);
  });

  /** A 409 whose read-back never settled, past the timeout, with Approve still held. */
  async function heldAfterTimeout() {
    const page = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await shownConflict(page);
    await elapse(15_000);
    const approveDisabled = () => approveForm(page.root)!.querySelector('button')!.disabled;
    expect(approveDisabled()).toBe(true);
    return { page, approveDisabled };
  }

  it('a retry that resolves but brings no load keeps Approve held', async () => {
    const { page, approveDisabled } = await heldAfterTimeout();
    navigationHooks.onInvalidateAll = () => {};
    retry(page.root)!.click();
    await settle();
    expect(notice(page.root)).toHaveLength(1);
    expect(approveDisabled()).toBe(true);
  });

  it('a good load releases the Approve a retry was for, though the retry never settles', async () => {
    const { page, approveDisabled } = await heldAfterTimeout();
    retry(page.root)!.click();
    await settle();
    await page.reload(view(compiled(5)));
    expect(notice(page.root)).toHaveLength(0);
    expect(approveDisabled()).toBe(false);
  });

  it('a good load releases nothing when no retry was made', async () => {
    const { page, approveDisabled } = await heldAfterTimeout();
    await page.reload(view(compiled(5)));
    expect(notice(page.root)).toHaveLength(0);
    expect(approveDisabled()).toBe(true);
  });

  it('a read-back that rejects after a good load does not bring the notice back', async () => {
    const page = await open();
    let reject!: (e: Error) => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((_r, no) => (reject = no));
    await hiddenAnswer(page);
    await page.reload(view(compiled(6)));
    reject(new Error('late'));
    await settle();
    expect(notice(page.root)).toHaveLength(0);
  });

  it('does not take focus from a control that gained it as the notice went', async () => {
    const page = await open();
    navigationHooks.onInvalidateAll = rejected;
    await shownConflict(page);
    const link = page.root.querySelector<HTMLAnchorElement>('[data-boot-edit]')!;
    const button = retry(page.root)!;
    button.focus();
    // Focus moves the instant the notice leaves the page, before the deferred focus of the tab runs.
    const box = button.parentElement!;
    const remove = box.remove.bind(box);
    box.remove = () => { remove(); link.focus(); };
    await page.reload(view(compiled(6)));
    expect(notice(page.root)).toHaveLength(0);
    expect(document.activeElement).toBe(link);
  });
});

/**
 * portal#3259: superforms awaits its own `invalidateAll()` before it applies a success, so a reload that never settles
 * leaves the tab on the old state with Approve locked. The same bound and notice as #3238 cover it.
 */
describe('portal#3259: a success whose reload never settles is shown, with a retry', () => {
  const FAILED = 'The refresh after your Approve didn’t complete, so this tab may be out of date.';
  const OK = () => result(200, 'Revision 5 approved.', 'success');
  const approved5 = view(compiled(5, { pending: false, approvedRevision: 5 }));
  const next6 = view(compiled(6, { approvedRevision: 5 }));
  const hung = () => new Promise<void>(() => {});
  const notice = (root: HTMLElement) => alerts(root, FAILED);
  const retry = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('[data-boot-readback] button');
  const reads = () => navigationCalls.filter((c) => c.fn === 'invalidateAll').length;
  afterEach(() => { vi.useRealTimers(); });
  const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const elapse = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await settle(); };
  /** A success answered while the reader is on the tab; superforms' own reload runs `onInvalidateAll`. */
  async function succeed(root: HTMLElement) {
    const land = await beginEnhanced(approveForm(root)!);
    void land(OK());
    await settle();
  }

  it('shows the notice at the bound, not before, with Approve still locked', async () => {
    const { root } = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await succeed(root);
    await elapse(14_000);
    expect(notice(root)).toHaveLength(0);
    await elapse(1_000);
    expect(notice(root)).toHaveLength(1);
    expect(retry(root)?.textContent?.trim()).toBe('Try again');
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(true);
    // Superforms' own reload is the only one: the bound starts no second request.
    expect(reads()).toBe(1);
  });

  it('the retry only re-reads, clears the notice and unlocks Approve for the newer revision', async () => {
    const { root, reload } = await open();
    const submits: Event[] = [];
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await succeed(root);
    await elapse(15_000);
    root.addEventListener('submit', (e) => submits.push(e), true);
    let landed: Promise<void> | undefined;
    navigationHooks.onInvalidateAll = () => (landed = reload(next6));
    retry(root)!.click();
    await landed;
    await settle();
    await elapse(60_000);
    expect(notice(root)).toHaveLength(0);
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(false);
    expect(reads()).toBe(2);
    expect(submits).toEqual([]);
  });

  it.each([['approved', approved5], ['with a newer revision pending', next6]])('a normal success that reads back %s leaves no notice', async (_n, next) => {
    const { root, reload } = await open();
    fakeTimers();
    let landed: Promise<void> | undefined;
    navigationHooks.onInvalidateAll = () => (landed = reload(next));
    await succeed(root);
    await landed;
    await settle();
    await elapse(60_000);
    expect(notice(root)).toHaveLength(0);
  });

  // Neither reloads anything, so no read is due and there is nothing to report.
  it.each([403, 404])('a %s answer starts no bound', async (status) => {
    const { root, props } = await open();
    fakeTimers();
    const land = await beginEnhanced(approveForm(root)!);
    const refused = result(status, 'No.');
    await land(refused);
    props.form = refused.data;
    await settle();
    await elapse(60_000);
    expect(notice(root)).toHaveLength(0);
  });

  it('a slow reload that arrives after the bound clears the notice and unlocks', async () => {
    const { root, reload } = await open();
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await succeed(root);
    await elapse(15_000);
    expect(notice(root)).toHaveLength(1);
    await reload(next6);
    expect(notice(root)).toHaveLength(0);
    expect(approveForm(root)!.querySelector('button')!.disabled).toBe(false);
  });
});
