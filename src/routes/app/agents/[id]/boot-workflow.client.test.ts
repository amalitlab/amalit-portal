// portal#1485: the Boot prompt tab is instructions, a four-step workflow and status.
// The source is edited on its own node page; the tab keeps Compile and Approve.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { captureUnhandledRejections, mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import type { BootSourceView, CompiledView, LintItem } from '$lib/server/boot-source';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

let mounted: Mounted<Record<string, unknown>> | null = null;
afterEach(() => { mounted?.unmount(); mounted = null; resetNavigationCalls(); });

const recompile: LintItem = { kind: 'RECOMPILE_AVAILABLE', position: 0, text: 'A newer revision of the source exists', targetUrn: null, pinnedRevision: 3, newerRevision: 4, workerField: null };
const compiled = (over: Partial<CompiledView> = {}): CompiledView => ({
  id: 'c1', urn: 'hrn:node:ada:sys:boot:compiled', memoryId: 'mem-sys', revision: 2, content: 'COMPILED TEXT', approvedRevision: 2, pending: false, lint: null, ...over,
});
const approved = { state: 'APPROVED' as const, tone: 'approved' as const, approval: { revision: 3 } as never, canApprove: false };
const notApproved = { state: 'NOT_APPROVED' as const, tone: 'neutral' as const, approval: null, canApprove: true };
const changed = { state: 'CHANGED' as const, tone: 'neutral' as const, approval: null, canApprove: false };
const source = (c: CompiledView | null = compiled(), revision = 3, approval: typeof approved | typeof notApproved | typeof changed = approved): BootSourceView => ({
  mode: 'source', node: { id: 'n1', urn: 'hrn:node:ada:sys:boot:source', memoryId: 'mem-sys', revision, content: '# Boot\n', approval }, compiled: c,
});

async function open(view: BootSourceView, canManageAgent: boolean | null = true) {
  const { reactiveProps } = await import('$lib/test/reactiveProps.svelte');
  const data = await pageData('a', { mentionOnly: false });
  const props = reactiveProps({ data: { ...data, canManageAgent, bootSource: view }, form: null } as Record<string, unknown>);
  mounted = mountComponent(Page as never, props as never) as Mounted<Record<string, unknown>>;
  await tick(5);
  [...mounted.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Boot prompt')!.click();
  await tick();
  const swap = async (next: BootSourceView) => { props.data = { ...(props.data as Record<string, unknown>), bootSource: next }; await tick(5); };
  return { root: mounted.target, swap };
}
const tab = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-boot-prompt-source]')!;
const step = (root: HTMLElement, name: string) => tab(root).querySelector<HTMLElement>(`[data-boot-step="${name}"]`);
const buttons = (el: Element | null) => [...(el?.querySelectorAll<HTMLButtonElement>('button') ?? [])].map((b) => b.textContent?.trim());
const outdated = (root: HTMLElement) => tab(root).querySelector('[data-boot-outdated]');

describe('portal#1485 intro and workflow', () => {
  it('opens with what a boot prompt is and links the published docs', async () => {
    const { root } = await open(source());
    const intro = tab(root).querySelector<HTMLElement>('[data-boot-intro]')!;
    expect(intro.textContent).toMatch(/compiled/i);
    const hrefs = [...intro.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(hrefs).toContain('https://docs.hadronmemory.com/reference/compile-boot-prompt/');
    expect(hrefs).toContain('https://docs.hadronmemory.com/reference/boot-prompt-pointers/');
  });
  it('shows the four steps in order', async () => {
    const { root } = await open(source());
    const steps = [...tab(root).querySelectorAll<HTMLElement>('ol[data-boot-steps] > li')].map((li) => li.dataset.bootStep);
    expect(steps).toEqual(['edit', 'review', 'compile', 'approve']);
  });
  it('Edit opens the source node page in a new tab, safely', async () => {
    const { root } = await open(source());
    const a = step(root, 'edit')!.querySelector<HTMLAnchorElement>('a[data-boot-edit]')!;
    expect(a.getAttribute('href')).toBe('/app/memories/mem-sys/nodes/n1');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
    expect(step(root, 'edit')!.textContent).toContain('revision 3');
  });
  it('Approve links to the compiled node page in a new tab', async () => {
    const { root } = await open(source());
    const a = step(root, 'approve')!.querySelector<HTMLAnchorElement>('a[data-boot-compiled-link]')!;
    expect(a.getAttribute('href')).toBe('/app/memories/mem-sys/nodes/c1');
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toContain('noopener');
  });
  it('step 2 shows the source approval state and says it is optional', async () => {
    const { root } = await open(source(compiled(), 3, notApproved));
    expect(step(root, 'review')!.textContent).toMatch(/optional/i);
    expect(step(root, 'review')!.textContent).toContain('Not approved');
    expect(step(root, 'review')!.querySelector('a')?.getAttribute('href')).toBe('/app/memories/mem-sys/nodes/n1');
  });
  it('step 2 says the status changed, not a status for another revision, when the approval read moved on', async () => {
    const { root } = await open(source(compiled(), 3, changed));
    expect(step(root, 'review')!.textContent).toContain('Approval status changed; reload to see it');
    expect(step(root, 'review')!.textContent).not.toMatch(/Revision \d+ of the source is approved/);
  });
});

describe('portal#1485 no editor in the tab (the action\'s removal is pinned in boot-source-action.test.ts)', () => {
  it('has no textarea, no saveBootSource form and no Save button', async () => {
    const { root } = await open(source());
    expect(tab(root).querySelector('textarea')).toBeNull();
    expect(root.querySelector('form[action="?/saveBootSource"]')).toBeNull();
    expect(buttons(tab(root))).not.toContain('Save');
    expect(buttons(tab(root))).not.toContain('Cancel');
    expect(tab(root).querySelector('[contenteditable]')).toBeNull();
  });
});

describe('portal#1485 Compile', () => {
  it('is enabled for a manager, whatever the source approval says', async () => {
    for (const approval of [approved, notApproved]) {
      const { root } = await open(source(compiled(), 3, approval));
      const btn = [...step(root, 'compile')!.querySelectorAll<HTMLButtonElement>('form[action="?/compileBootPrompt"] button')];
      expect(btn).toHaveLength(1);
      expect(btn[0].disabled).toBe(false);
      expect(btn[0].hasAttribute('aria-describedby')).toBe(false);
      mounted?.unmount(); mounted = null;
    }
  });
});

describe('portal#1485 warnings', () => {
  it('an unapproved compiled revision shows its existing notice once', async () => {
    const { root } = await open(source(compiled({ revision: 5, pending: true, approvedRevision: 2 })));
    const text = tab(root).textContent!;
    const sentence = 'Revision 5 is ready but not approved. Revision 2 is the latest approved revision.';
    expect(text.split(sentence)).toHaveLength(2);
    expect(buttons(step(root, 'approve'))).toContain('Approve');
  });
  it('no approved revision at all shows the existing notice once', async () => {
    const { root } = await open(source(compiled({ approvedRevision: null, pending: false })));
    expect(tab(root).textContent!.split('No compiled revision is approved yet')).toHaveLength(2);
  });
  it('outdated shows when the compiled lint carries RECOMPILE_AVAILABLE, with nothing pending', async () => {
    const { root } = await open(source(compiled({ lint: { items: [recompile], total: 1, nextCursor: null } })));
    expect(outdated(root)?.textContent).toMatch(/source has changed/i);
    expect(tab(root).querySelector('[data-boot-approve]')).toBeNull();
  });
  it('outdated shows while a revision is pending too', async () => {
    const { root } = await open(source(compiled({ revision: 5, pending: true, lint: { items: [recompile], total: 1, nextCursor: null } })));
    expect(outdated(root)).not.toBeNull();
  });
  it('an approved, current compiled prompt shows neither notice', async () => {
    const { root } = await open(source());
    expect(outdated(root)).toBeNull();
    expect(tab(root).textContent).not.toContain('ready but not approved');
    expect(tab(root).textContent).not.toContain('No compiled revision is approved yet');
    expect(step(root, 'approve')!.textContent).toContain('Revision 2 is approved.');
    expect(tab(root).textContent).not.toMatch(/approved.{0,40}(is live|workers get)/i);
  });
  it('other lint kinds are not an outdated warning', async () => {
    const { root } = await open(source(compiled({ lint: { items: [{ ...recompile, kind: 'BROKEN_INCLUDE' }], total: 1, nextCursor: null } })));
    expect(outdated(root)).toBeNull();
  });
  it('the flow the tab exists for: edit elsewhere, Refresh, and the prompt is outdated', async () => {
    const { root, swap } = await open(source());
    expect(outdated(root)).toBeNull();
    const refresh = [...step(root, 'edit')!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Refresh')!;
    // The reload itself delivers what the server answers after the source got revision 4 on its node page.
    navigationHooks.onInvalidateAll = () => swap(source(compiled({ lint: { items: [recompile], total: 1, nextCursor: null } }), 4, notApproved));
    refresh.click();
    await tick(10);
    expect(navigationCalls.map((c) => c.fn)).toContain('invalidateAll');
    expect(step(root, 'edit')!.textContent).toContain('revision 4');
    expect(step(root, 'review')!.textContent).toContain('Not approved');
    expect(outdated(root)).not.toBeNull();
  });
});

describe('portal#1485 readers who cannot manage the Agent', () => {
  it('see the intro and the steps, but no Compile or Approve and no outdated warning', async () => {
    // Even if a lint item reached the page, the warning is only for whoever may compile.
    const { root } = await open(source(compiled({ revision: 5, pending: true, lint: { items: [recompile], total: 1, nextCursor: null } })), false);
    expect(tab(root).querySelector('[data-boot-intro]')).not.toBeNull();
    expect(tab(root).querySelectorAll('ol[data-boot-steps] > li')).toHaveLength(4);
    expect(root.querySelector('form[action="?/compileBootPrompt"]')).toBeNull();
    expect(root.querySelector('form[action="?/approveBootPrompt"]')).toBeNull();
    expect(outdated(root)).toBeNull();
  });
});

describe('portal#1912 Refresh when the reload rejects', () => {
  const refreshButton = (root: HTMLElement) => [...tab(root).querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Refresh/.test(b.textContent?.trim() ?? ''))!;
  it('shows a retryable error, leaves nothing unhandled, and clears it on a good retry', async () => {
    const { root } = await open(source());
    navigationHooks.onInvalidateAll = () => Promise.reject(new Error('reload failed'));
    const unhandled = await captureUnhandledRejections(async () => { refreshButton(root).click(); await tick(5); });
    expect(unhandled).toEqual([]);
    expect(tab(root).querySelector('[data-boot-refresh-error]')?.getAttribute('role')).toBe('alert');
    expect(tab(root).querySelector('[data-boot-refresh-error]')?.textContent).toMatch(/Couldn’t refresh/);
    expect(refreshButton(root).disabled).toBe(false);
    expect(refreshButton(root).getAttribute('aria-busy')).toBe('false');
    navigationHooks.onInvalidateAll = undefined;
    refreshButton(root).click(); await tick(5);
    expect(tab(root).querySelector('[data-boot-refresh-error]')?.textContent).toBe('');
  });
  it('keeps the alert region mounted and empty until a reload fails, and the same node holds the text', async () => {
    const { root } = await open(source());
    const region = tab(root).querySelector('[data-boot-refresh-error]')!;
    expect(region.getAttribute('role')).toBe('alert');
    expect(region.textContent).toBe('');
    navigationHooks.onInvalidateAll = () => Promise.reject(new Error('reload failed'));
    await captureUnhandledRejections(async () => { refreshButton(root).click(); await tick(5); });
    expect(tab(root).querySelector('[data-boot-refresh-error]')).toBe(region);
    expect(region.textContent).toMatch(/Couldn’t refresh/);
  });
  it('shows no error text when the reload succeeds', async () => {
    const { root } = await open(source());
    refreshButton(root).click(); await tick(5);
    expect(tab(root).querySelector('[data-boot-refresh-error]')?.textContent).toBe('');
  });
  // portal#1998 F11: the request boundary. One click is exactly one reload, whatever the outcome.
  it('one click asks for exactly one reload, failed or not', async () => {
    const { root } = await open(source());
    const reloads = () => navigationCalls.filter((c) => c.fn === 'invalidateAll').length;
    navigationHooks.onInvalidateAll = () => Promise.reject(new Error('reload failed'));
    await captureUnhandledRejections(async () => { refreshButton(root).click(); await tick(5); });
    expect(reloads()).toBe(1);
    navigationHooks.onInvalidateAll = undefined;
    refreshButton(root).click(); await tick(5);
    expect(reloads()).toBe(2);
  });
  // portal#1998 F11: a repeat failure is announced again. The retry clears the old message while it
  // is in flight, so the second failure writes into an empty alert region instead of sitting unchanged.
  it('a retry clears the old error while it runs, and a second failure announces it again', async () => {
    const { root } = await open(source());
    const region = tab(root).querySelector('[data-boot-refresh-error]')!;
    navigationHooks.onInvalidateAll = () => Promise.reject(new Error('reload failed'));
    await captureUnhandledRejections(async () => { refreshButton(root).click(); await tick(5); });
    expect(region.textContent).toMatch(/Couldn’t refresh/);
    let fail!: (e: Error) => void;
    navigationHooks.onInvalidateAll = () => new Promise<void>((_, reject) => { fail = reject; });
    refreshButton(root).click(); await tick(5);
    expect(region.textContent).toBe('');
    expect(refreshButton(root).disabled).toBe(true);
    await captureUnhandledRejections(async () => { fail(new Error('reload failed again')); await tick(5); });
    expect(region.textContent).toMatch(/Couldn’t refresh/);
    expect(refreshButton(root).disabled).toBe(false);
  });
});

// portal#3256: invalidateAll() never settles when the reload answers 200 with a body that does not parse (portal#3235),
// so Refresh ends its busy state after 15 s.
describe('portal#3256 Refresh when the reload never settles', () => {
  const hung = () => new Promise<void>(() => {});
  const refreshButton = (root: HTMLElement) => [...tab(root).querySelectorAll<HTMLButtonElement>('button')].find((b) => /^Refresh/.test(b.textContent?.trim() ?? ''))!;
  const note = (root: HTMLElement) => tab(root).querySelector('[data-boot-refresh-error]')!.textContent;
  const reloads = () => navigationCalls.filter((c) => c.fn === 'invalidateAll').length;
  const fakeTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const elapse = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); await Promise.resolve(); await tick(); };
  const press = async (root: HTMLElement) => { refreshButton(root).click(); await elapse(0); };
  afterEach(() => { vi.useRealTimers(); });
  /** Every reload from here on is held until the test settles it. */
  function held() {
    const out: { ok: () => void; fail: () => void }[] = [];
    navigationHooks.onInvalidateAll = () => new Promise<void>((resolve, reject) => { out.push({ ok: resolve, fail: () => reject(new Error('reload failed')) }); });
    return out;
  }

  it('after 15 s the button is usable again, the note shows, and another press reloads', async () => {
    const { root } = await open(source());
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await press(root);
    await elapse(14_999);
    expect(refreshButton(root).textContent?.trim()).toBe('Refreshing...');
    expect(refreshButton(root).disabled).toBe(true);
    expect(note(root)).toBe('');
    await elapse(1);
    expect(refreshButton(root).textContent?.trim()).toBe('Refresh');
    expect(refreshButton(root).disabled).toBe(false);
    expect(refreshButton(root).getAttribute('aria-busy')).toBe('false');
    expect(note(root)).toMatch(/Couldn’t refresh/);
    await press(root);
    expect(reloads()).toBe(2);
    expect(note(root)).toBe('');
    expect(refreshButton(root).disabled).toBe(true);
  });

  it('a slow reload of the newest press that completes after the bound clears the note', async () => {
    const { root } = await open(source());
    fakeTimers();
    const out = held();
    await press(root);
    await elapse(15_000);
    out[0].ok();
    await elapse(0);
    expect(note(root)).toBe('');
    expect(refreshButton(root).disabled).toBe(false);
  });

  it.each(['ok', 'fail'] as const)('an older press that settles late (%s) changes nothing about a newer one', async (how) => {
    const { root } = await open(source());
    fakeTimers();
    const out = held();
    await press(root);
    await elapse(15_000);
    await press(root);
    out[0][how]();
    await elapse(0);
    expect(refreshButton(root).disabled).toBe(true);
    expect(note(root)).toBe('');
    // The newer press keeps its own bound.
    await elapse(15_000);
    expect(refreshButton(root).disabled).toBe(false);
    expect(note(root)).toMatch(/Couldn’t refresh/);
  });

  it.each(['ok', 'fail'] as const)('a press that settled within the bound (%s) is not judged again at 15 s', async (how) => {
    const { root } = await open(source());
    fakeTimers();
    const out = held();
    await press(root);
    await elapse(1_000);
    out[0][how]();
    await elapse(0);
    const said = note(root);
    expect(said === '').toBe(how === 'ok');
    expect(vi.getTimerCount()).toBe(0);
    await elapse(15_000);
    expect(note(root)).toBe(said);
  });

  it('leaves no timer behind when the tab is torn down', async () => {
    const { root, swap } = await open(source());
    fakeTimers();
    navigationHooks.onInvalidateAll = hung;
    await press(root);
    expect(vi.getTimerCount()).toBe(1);
    await swap({ mode: 'unknown' } as unknown as BootSourceView);
    expect(root.querySelector('[data-boot-prompt-source]')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });
});
