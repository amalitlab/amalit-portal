/**
 * portal#3301 (UX review on the issue) — the Agent Settings tab's waiting-task weight, mounted through the page: its own
 * section right after "Open task limit", own form and Save; managers only, and only when the field is a number; hundredths
 * validation with its reason in an alert; the server's refusal shown beside the control; its write-recovery key is its own.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetStubPage } from '$lib/test/stubs/app-stores';
import { submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { beginWrite, clearRecovery, recoveryOf } from '$lib/write-recovery.svelte';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  resetStubPage();
  clearRecovery('open-task-limit:a');
  clearRecovery('waiting-task-weight:a');
});

async function mountSettings(canManage: boolean | undefined, weight: number | undefined = 1) {
  const data = { ...(await pageData('a', null, { openTaskLimit: 3, ...(weight === undefined ? {} : { waitingTaskWeight: weight }) })), canManageAgent: canManage };
  const m = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Settings')!.click();
  flushSync();
  return m.target;
}
const sel = 'form[action="?/updateWaitingTaskWeight"]';
const input = (root: HTMLElement) => root.querySelector<HTMLInputElement>(`${sel} input[name="waitingTaskWeight"]`);
const form = (root: HTMLElement) => root.querySelector<HTMLFormElement>(sel)!;
const save = (root: HTMLElement) => form(root).querySelector<HTMLButtonElement>('button[type="submit"]')!;
function type(el: HTMLInputElement, value: string) {
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}
const REASON = 'Enter a number from 0.1 to 1 with at most two decimals.';

describe('Agent Settings: waiting-task weight (portal#3301)', () => {
  it('is its own section right after "Open task limit", titled once, with its own form', async () => {
    const root = await mountSettings(true, 0.5);
    const limit = root.querySelector('form[action="?/updateOpenTaskLimit"]')!.closest('section')!;
    const weight = form(root).closest('section')!;
    expect(limit.nextElementSibling).toBe(weight);
    expect(limit.contains(form(root))).toBe(false);
    const h = weight.querySelector('h2')!;
    expect(h.textContent?.trim()).toBe('Waiting task weight');
    expect(input(root)!.getAttribute('aria-labelledby')).toBe(h.id);
    expect(input(root)).toMatchObject({ type: 'number', min: '0.1', max: '1', step: '0.01', value: '0.5' });
    expect(input(root)!.getAttribute('inputmode')).toBe('decimal');
    expect(form(root).textContent).toMatch(/only waiting for a child task/);
  });

  it('Save is on only for a change, judged in hundredths ("1.0" over a saved 1 is no change)', async () => {
    const root = await mountSettings(true, 1);
    expect(save(root).disabled).toBe(true);
    type(input(root)!, '1.0');
    expect(save(root).disabled).toBe(true);
    expect(form(root).querySelector('[role="alert"]')!.hasAttribute('hidden')).toBe(true);
    type(input(root)!, '0.5');
    expect(save(root).disabled).toBe(false);
  });

  it('saving a valid value sends it', async () => {
    const root = await mountSettings(true, 1);
    type(input(root)!, '0.29');
    const { cancelled, formData } = await submitEnhanced(form(root), true);
    expect(cancelled).toBe(false);
    expect(formData.get('waitingTaskWeight')).toBe('0.29');
  });

  it.each(['0', '0.07', '1.01', '0.123', ''])('%j cannot be saved, and the reason is shown in an alert', async (bad) => {
    const root = await mountSettings(true, 1);
    type(input(root)!, bad);
    expect(save(root).disabled).toBe(true);
    expect((await submitEnhanced(form(root))).cancelled).toBe(true);
    expect(form(root).querySelector('[role="alert"]')!.textContent).toBe(REASON);
    expect(input(root)!.getAttribute('aria-describedby')).toBeTruthy();
  });

  it('shows the server text beside the control when it refuses, keeping the typed value', async () => {
    const root = await mountSettings(true, 1);
    type(input(root)!, '0.5');
    await submitEnhancedWithResult(form(root), { type: 'failure', status: 400, data: { waitingTaskWeightError: 'waitingTaskWeight must be from 0.1 to 1.' } });
    flushSync();
    expect(form(root).querySelector('[role="alert"]')!.textContent).toBe('waitingTaskWeight must be from 0.1 to 1.');
    expect(input(root)!.value).toBe('0.5');
  });

  it('only a manager sees it, and only when the field is a number', async () => {
    expect(input(await mountSettings(false))).toBeNull();
    expect(input(await mountSettings(undefined))).toBeNull();
    expect(input(await mountSettings(true, undefined))).toBeNull();
  });

  it('its write-recovery lock is its own: a lock on the open-task limit does not disable this form', async () => {
    const root = await mountSettings(true, 1);
    beginWrite('open-task-limit:a', '5');
    flushSync();
    type(input(root)!, '0.5');
    expect(input(root)!.disabled).toBe(false);
    expect(save(root).disabled).toBe(false);
    beginWrite('waiting-task-weight:a', '0.5');
    flushSync();
    expect(input(root)!.disabled).toBe(true);
    expect(recoveryOf('waiting-task-weight:a')).toBeDefined();
  });
});
