/**
 * portal#3306 — the rename control and its confirmation dialog: what the reader sees before the
 * rename is sent, and what each answer does. P2-P6 of the issue.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { kitAppliedResults, resetKitAppliedResults, submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { liveWorkerProps } from '$lib/test/fixtures/rename-worker-live-props.svelte';
import RenameWorker from './RenameWorker.svelte';
import RenameWorkerDialog from './RenameWorkerDialog.svelte';

let oldShow: PropertyDescriptor | undefined, oldClose: PropertyDescriptor | undefined;
beforeAll(() => {
  oldShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal'); oldClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.open = true; } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.open = false; } });
});
afterAll(() => {
  for (const [key, old] of [['showModal', oldShow], ['close', oldClose]] as const) { if (old) Object.defineProperty(HTMLDialogElement.prototype, key, old); else Reflect.deleteProperty(HTMLDialogElement.prototype, key); }
});
let mounted: ReturnType<typeof mountComponent> | undefined;
afterEach(() => { mounted?.unmount(); mounted = undefined; resetKitAppliedResults(); });

const worker = { name: 'Dara', urn: 'ama:worker:hadronmemory.com:team:dara' };
const mount = () => { mounted = mountComponent(RenameWorker, { worker, workerKey: 'w-1' }); return mounted.target; };
const nameInput = () => document.querySelector<HTMLInputElement>('#worker-rename-name')!;
const type = (v: string) => { const i = nameInput(); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); flushSync(); };
const previewForm = () => document.querySelector<HTMLFormElement>('form[action="?/renameWorkerPreview"]')!;
const dialog = () => document.querySelector<HTMLDialogElement>('[data-testid="rename-dialog"]');
const confirmForm = () => document.querySelector<HTMLFormElement>('form[action="?/renameWorker"]')!;
const counts = (over = {}) => ({ type: 'success' as const, status: 200, data: { renamePreview: { key: 'w-1', name: 'Dora', counts: { sessions: 12, chatMessages: 340, workRecords: 7 }, ...over } } });
const open = async (over = {}) => { mount(); type('Dora'); await submitEnhancedWithResult(previewForm(), counts(over)); flushSync(); await tick(); };

describe('the control', () => {
  it('starts on the current name and sends the typed name to the preview, not the rename', async () => {
    mount();
    expect(nameInput().value).toBe('Dara');
    expect(document.querySelector('form[action="?/renameWorker"]')).toBeNull();
    type('Dora');
    const { formData } = await submitEnhanced(previewForm(), true);
    expect(formData.get('name')).toBe('Dora');
  });
});

describe('P2: the confirmation shows the history, and cancel sends nothing', () => {
  it('shows sessions, chat messages, work records, the URN and the stays line', async () => {
    await open();
    expect(dialog()).not.toBeNull();
    expect(document.querySelector('[data-testid="rename-count-sessions"]')?.textContent).toBe('12');
    expect(document.querySelector('[data-testid="rename-count-chat-messages"]')?.textContent).toBe('340');
    expect(document.querySelector('[data-testid="rename-count-work-records"]')?.textContent).toBe('7');
    expect(dialog()!.textContent).toContain('The slug and URN change with the name, and the old URN no longer resolves. Old chat messages and work records keep the old name.');
    expect(dialog()!.textContent!.replace(/\s+/g, '')).toContain('ama:worker:hadronmemory.com:team:dara');
    expect(dialog()!.textContent).not.toMatch(/mention/i);
  });
  it('Cancel closes the dialog without a rename', async () => {
    await open();
    const cancel = [...dialog()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!;
    cancel.click(); flushSync(); await tick();
    expect(dialog()).toBeNull();
    expect(nameInput().value).toBe('Dora');
  });
  it('focus starts on the safe button and returns to the opener on close', async () => {
    mount(); type('Dora');
    nameInput().focus();
    await submitEnhancedWithResult(previewForm(), counts()); flushSync(); await tick();
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel');
    dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); flushSync(); await tick();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(nameInput());
  });
});

describe('P3: no counts, no rename', () => {
  it('a failed read shows an error and offers no confirm form at all', async () => {
    await open({ counts: null });
    expect(document.querySelector('[data-testid="rename-counts-failed"]')).not.toBeNull();
    expect(confirmForm()).toBeNull();
    expect(dialog()!.querySelector('button[type="submit"]')).toBeNull();
    expect([...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim()).filter(Boolean)).toEqual(['Close']);
  });
  it('an answer for another worker is treated as a failed read', async () => {
    await open({ key: 'w-OTHER' });
    expect(confirmForm()).toBeNull();
  });
});

describe('P4/P6: confirm sends one rename, whatever the size of the counts', () => {
  it('a 12-session worker and a 0-session worker get the same confirm', async () => {
    await open();
    const withHistory = [...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim());
    mounted!.unmount();
    await open({ counts: { sessions: 0, chatMessages: 0, workRecords: 0 } });
    expect([...dialog()!.querySelectorAll('button')].map((b) => b.textContent?.trim())).toEqual(withHistory);
    expect(dialog()!.querySelector('input[type="checkbox"], input[type="text"]')).toBeNull();
  });
  it('confirm posts the typed name; a success runs the page update and shows the new name', async () => {
    await open();
    const update = vi.fn(async () => {});
    const { formData } = { formData: new FormData(confirmForm()) };
    expect(formData.get('name')).toBe('Dora');
    await submitEnhancedWithResult(confirmForm(), { type: 'success', status: 200, data: { rename: { key: 'w-1', ok: true, name: 'Dora' } } }, { update });
    flushSync(); await tick();
    expect(update).toHaveBeenCalledTimes(1);
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-testid="rename-done"]')?.textContent).toContain('Renamed to Dora.');
  });
  it('a second press while pending is cancelled', async () => {
    await open();
    let release!: () => void;
    const hold = new Promise<void>((r) => { release = r; });
    const first = submitEnhancedWithResult(confirmForm(), { type: 'success', status: 200, data: { rename: { key: 'w-1', ok: true, name: 'Dora' } } }, { beforeResult: () => hold });
    await tick();
    expect((await submitEnhanced(confirmForm())).cancelled).toBe(true);
    release(); await first;
  });
});

describe('P5: each name refusal is inline with its code and the typed value stays', () => {
  it.each(['WORKER_NAME_TAKEN', 'WORKER_NAME_CONFUSABLE', 'WORKER_NAME_RESERVED', 'WORKER_NAME_RESERVED_TEAM_PREFIX'])('%s', async (code) => {
    await open();
    await submitEnhancedWithResult(confirmForm(), { type: 'failure', status: 409, data: { rename: { key: 'w-1', refusal: { code, outcomeUnknown: false, message: 'Say it plainly.' } } } });
    flushSync(); await tick();
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-testid="rename-refusal"]')?.textContent).toContain('Say it plainly.');
    expect(document.querySelector('[data-testid="rename-refusal-code"]')?.textContent).toBe(code);
    expect(nameInput().value).toBe('Dora');
    expect(nameInput().getAttribute('aria-invalid')).toBe('true');
    expect(document.querySelector('[data-testid="rename-done"]')).toBeNull();
  });
  it('a blank name from the preview shows WORKER_NAME_REQUIRED and opens no dialog', async () => {
    mount(); type('');
    await submitEnhancedWithResult(previewForm(), { type: 'failure', status: 400, data: { renamePreview: { key: 'w-1', name: '', counts: null, refusal: { code: 'WORKER_NAME_REQUIRED', outcomeUnknown: false, message: 'A worker needs a name.' } } } });
    flushSync(); await tick();
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-testid="rename-refusal-code"]')?.textContent).toBe('WORKER_NAME_REQUIRED');
  });
});

const renameButton = () => document.querySelector<HTMLButtonElement>('form[action="?/renameWorkerPreview"] button[type="submit"]')!;
const redirect = { type: 'redirect', status: 303, location: '/signin' } as never;

describe('#3367 fix head: focus, redirects, unchanged name, refusal layout', () => {
  it('the Rename button is aria-disabled, never disabled, while the counts are read, so it keeps focus for the dialog to return to', async () => {
    mount(); type('Dora');
    renameButton().focus();
    let release!: () => void;
    const hold = new Promise<void>((r) => { release = r; });
    const read = submitEnhancedWithResult(previewForm(), counts(), { beforeResult: () => hold });
    await tick(); flushSync();
    expect(renameButton().disabled).toBe(false);
    expect(renameButton().getAttribute('aria-disabled')).toBe('true');
    release(); await read; flushSync(); await tick();
    expect(document.activeElement?.textContent?.trim()).toBe('Cancel');
    dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); flushSync(); await tick();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(renameButton());
  });
  it('a refusal in the dialog leaves focus on the name field once the modal is gone', async () => {
    await open();
    await submitEnhancedWithResult(confirmForm(), { type: 'failure', status: 409, data: { rename: { key: 'w-1', refusal: { code: 'WORKER_NAME_TAKEN', outcomeUnknown: false, message: 'Taken.' } } } });
    flushSync(); await tick(); await tick();
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(nameInput());
  });
  it('a redirect from the counts read is applied, and opens no dialog', async () => {
    mount(); type('Dora');
    await submitEnhancedWithResult(previewForm(), redirect); flushSync(); await tick();
    expect(kitAppliedResults).toEqual([redirect]);
    expect(dialog()).toBeNull();
  });
  it('a redirect from the rename is applied and never reads as "we couldn’t tell"', async () => {
    await open();
    await submitEnhancedWithResult(confirmForm(), redirect); flushSync(); await tick();
    expect(kitAppliedResults).toEqual([redirect]);
    expect(document.body.textContent).not.toMatch(/couldn.t tell/i);
  });
  it('an unchanged name opens no dialog and sends nothing', async () => {
    mount();
    expect((await submitEnhanced(previewForm())).cancelled).toBe(true);
    type('  Dara  ');
    expect((await submitEnhanced(previewForm())).cancelled).toBe(true);
    expect(dialog()).toBeNull();
  });
  it('restoring the old name clears a stale refusal', async () => {
    mount(); type('');
    await submitEnhancedWithResult(previewForm(), { type: 'failure', status: 400, data: { renamePreview: { key: 'w-1', name: '', counts: null, refusal: { code: 'WORKER_NAME_TAKEN', outcomeUnknown: false, message: 'Pick another.' } } } });
    flushSync(); await tick();
    expect(document.querySelector('[data-testid="rename-refusal"]')).not.toBeNull();
    type('Dara');
    expect((await submitEnhanced(previewForm())).cancelled).toBe(true);
    flushSync(); await tick();
    expect(document.querySelector('[data-testid="rename-refusal"]')).toBeNull();
  });
  it('the refusal code sits on its own line, apart from the sentence', async () => {
    mount(); type('');
    await submitEnhancedWithResult(previewForm(), { type: 'failure', status: 400, data: { renamePreview: { key: 'w-1', name: '', counts: null, refusal: { code: 'WORKER_NAME_TAKEN', outcomeUnknown: false, message: 'Pick another.' } } } });
    flushSync(); await tick();
    expect(document.querySelector('[data-testid="rename-refusal-code"]')?.className).toContain('block');
  });
});

const renameDone = { type: 'success', status: 200, data: { rename: { key: 'w-1', ok: true, name: 'Dora' } } } as const;
const refusedWith = (code: string | null) => ({ type: 'failure' as const, status: 409, data: { rename: { key: 'w-1', refusal: { code, outcomeUnknown: false, message: 'Refused.' } } } });
const holdOpen = () => { let release!: () => void; const hold = new Promise<void>((r) => { release = r; }); return { hold, release }; };

describe('#3385: the dialog closes only through the parent, and names the worker it was opened for', () => {
  it('a close the browser makes itself (a second Escape) is reported, so Rename opens the dialog again', async () => {
    await open();
    dialog()!.dispatchEvent(new Event('close')); flushSync(); await tick();
    expect(dialog()).toBeNull();
    await submitEnhancedWithResult(previewForm(), counts()); flushSync(); await tick();
    expect(dialog()).not.toBeNull();
  });
  it('a browser close while the rename is in flight puts the modal back and keeps the preview', async () => {
    await open();
    const { hold, release } = holdOpen();
    const sent = submitEnhancedWithResult(confirmForm(), renameDone, { beforeResult: () => hold });
    await tick();
    dialog()!.open = false;
    dialog()!.dispatchEvent(new Event('close')); flushSync(); await tick();
    expect(dialog()).not.toBeNull();
    expect(dialog()!.open).toBe(true);
    release(); await sent; flushSync(); await tick();
    expect(dialog()).toBeNull();
  });
  it('Escape while a rename is pending does not close the dialog; Cancel is disabled', async () => {
    await open();
    const { hold, release } = holdOpen();
    const sent = submitEnhancedWithResult(confirmForm(), renameDone, { beforeResult: () => hold });
    await tick();
    const esc = new Event('cancel', { cancelable: true });
    dialog()!.dispatchEvent(esc); flushSync(); await tick();
    expect(esc.defaultPrevented).toBe(true);
    expect(dialog()).not.toBeNull();
    expect([...dialog()!.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Cancel')!.disabled).toBe(true);
    release(); await sent;
  });
  it('the title keeps the name the dialog opened for when a rename refreshes worker.name under it', async () => {
    const live = liveWorkerProps(worker, 'w-1');
    mounted = mountComponent(RenameWorker, live.props);
    type('Dora');
    await submitEnhancedWithResult(previewForm(), counts()); flushSync(); await tick();
    expect(document.querySelector('#rename-worker-title')?.textContent).toBe('Rename Dara to Dora?');
    live.setName('Dora'); flushSync(); await tick();
    expect(document.querySelector('#rename-worker-title')?.textContent).toBe('Rename Dara to Dora?');
  });
  it('focus returns to the Rename button even when the click never focused it (Safari, Firefox on macOS)', async () => {
    mount(); type('Dora');
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);
    await submitEnhancedWithResult(previewForm(), counts()); flushSync(); await tick();
    dialog()!.dispatchEvent(new Event('cancel', { cancelable: true })); flushSync(); await tick();
    expect(document.activeElement).toBe(renameButton());
  });
});

describe('#3385: an error result, a foreign key and a refusal that is not about the name', () => {
  it('an error result from the counts read is a failed read: the dialog offers no confirm', async () => {
    mount(); type('Dora');
    await submitEnhancedWithResult(previewForm(), { type: 'error', status: 500, error: new Error('x') } as never); flushSync(); await tick();
    expect(document.querySelector('[data-testid="rename-counts-failed"]')).not.toBeNull();
    expect(confirmForm()).toBeNull();
  });
  it('an error result from the rename says we could not tell, and the typed name stays', async () => {
    await open();
    await submitEnhancedWithResult(confirmForm(), { type: 'error', status: 500, error: new Error('x') } as never); flushSync(); await tick();
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-testid="rename-refusal"]')?.textContent).toMatch(/couldn.t tell/i);
    expect(nameInput().value).toBe('Dora');
  });
  it('a rename answer keyed to another worker is not trusted: it reads as "we couldn’t tell", never as done', async () => {
    await open();
    await submitEnhancedWithResult(confirmForm(), { ...renameDone, data: { rename: { key: 'w-OTHER', ok: true, name: 'Dora' } } } as never); flushSync(); await tick();
    expect(document.querySelector('[data-testid="rename-done"]')).toBeNull();
    expect(document.querySelector('[data-testid="rename-refusal"]')?.textContent).toMatch(/couldn.t tell/i);
  });
  it.each(['FORBIDDEN', 'WORKER_RETIRED', 'IMPERSONATION_READ_ONLY', null])('a %s refusal is shown but does not mark the name field invalid', async (code) => {
    await open();
    await submitEnhancedWithResult(confirmForm(), refusedWith(code)); flushSync(); await tick();
    expect(document.querySelector('[data-testid="rename-refusal"]')).not.toBeNull();
    expect(nameInput().hasAttribute('aria-invalid')).toBe(false);
  });
  it('a refusal from the counts read (the worker is gone) is shown on the form and opens no dialog', async () => {
    mount(); type('Dora');
    await submitEnhancedWithResult(previewForm(), { type: 'failure', status: 404, data: { renamePreview: { key: 'w-1', name: 'Dora', counts: null, refusal: { code: 'WORKER_NOT_FOUND', outcomeUnknown: false, message: 'Gone.' } } } });
    flushSync(); await tick();
    expect(dialog()).toBeNull();
    expect(document.querySelector('[data-testid="rename-refusal-code"]')?.textContent).toBe('WORKER_NOT_FOUND');
    expect(nameInput().hasAttribute('aria-invalid')).toBe(false);
  });
});

describe('#3385: teardown', () => {
  const mountDialog = () => {
    const onresult = vi.fn(); const onclose = vi.fn();
    mounted = mountComponent(RenameWorkerDialog, { worker, name: 'Dora', counts: { sessions: 1, chatMessages: 2, workRecords: 3 }, workerKey: 'w-1', onresult, onclose } as never);
    return { onresult, onclose };
  };
  it('an answer that lands after the dialog is gone reports nothing to the parent', async () => {
    const { onresult } = mountDialog();
    const { hold, release } = holdOpen();
    const sent = submitEnhancedWithResult(confirmForm(), renameDone, { beforeResult: () => hold });
    await tick();
    mounted!.unmount();
    release(); await sent; await tick();
    expect(onresult).not.toHaveBeenCalled();
  });
  it('the close event our own teardown causes is not reported as the reader closing the dialog', async () => {
    // Real browsers fire `close` after dialog.close(); the harness stub does not, so make it.
    const stub = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close')!;
    Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.open = false; this.dispatchEvent(new Event('close')); } });
    try {
      const { onclose } = mountDialog();
      mounted!.unmount();
      await tick();
      expect(onclose).not.toHaveBeenCalled();
    } finally { Object.defineProperty(HTMLDialogElement.prototype, 'close', stub); }
  });
});
