/**
 * portal#3303 (hadron-server#4531): the dark-team window control on the Settings tab. A manager reads and changes
 * it with the range and default stated; the server's sentence for a refusal shows in place; a participant reads
 * the value and gets no controls; an absent or failed read is never shown as the default.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { applyAction, beginEnhanced, submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { navigationCalls, navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import AppDarkWindow from './AppDarkWindow.svelte';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
});
function mountIt(props: Record<string, unknown>) {
  const m = mountComponent(AppDarkWindow as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m.target;
}
const ok = (seconds: number) => ({ kind: 'ok', seconds });
const field = (root: HTMLElement) => root.querySelector<HTMLInputElement>('input[name="seconds"]')!;
function type(root: HTMLElement, v: string) {
  const i = field(root);
  i.value = v;
  i.dispatchEvent(new Event('input', { bubbles: true }));
  flushSync();
}

describe('dark-team window control (portal#3303)', () => {
  it('a manager sees the stored value, with the range and the default stated', async () => {
    const root = mountIt({ read: ok(3600), canManage: true });
    await tick();
    expect(field(root).value).toBe('3600');
    expect(root.textContent).toMatch(/600/);
    expect(root.textContent).toMatch(/86[, ]?400/);
    expect(root.textContent).toMatch(/1[, ]?800/);
    expect(root.querySelector('label[for]')).not.toBeNull();
  });

  it('Save is off until the value changes, then sends what was typed', async () => {
    const root = mountIt({ read: ok(1800), canManage: true });
    await tick();
    const save = root.querySelector<HTMLButtonElement>('form button[type="submit"]')!;
    expect(save.getAttribute('aria-disabled')).toBe('true');
    type(root, '900');
    expect(save.getAttribute('aria-disabled')).toBe('false');
    expect(field(root).value).toBe('900');
    const { cancelled, formData } = await submitEnhanced(root.querySelector('form')!, true);
    expect(cancelled).toBe(false);
    expect(formData.get('seconds')).toBe('900');
  });

  it('shows the server sentence in place for a refusal and keeps what was typed', async () => {
    const root = mountIt({ read: ok(1800), canManage: true });
    await tick();
    type(root, '5');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status: 400, data: { teamDarkWindowError: 'Must be between 600 and 86400.' } });
    await tick(3);
    expect(root.querySelector('[role="alert"]')?.textContent).toContain('Must be between 600 and 86400.');
    expect(field(root).value).toBe('5');
  });

  it('an unconfirmed save re-reads and keeps the draft', async () => {
    resetNavigationCalls();
    const root = mountIt({ read: ok(1800), canManage: true });
    await tick();
    type(root, '900');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status: 502, data: { teamDarkWindowError: 'x', uncertain: true } });
    await tick(3);
    expect(navigationCalls.some((c) => c.fn === 'invalidateAll')).toBe(true);
    expect(root.querySelector('[role="alert"]')?.textContent).not.toMatch(/not saved/i);
    expect(field(root).value).toBe('900');
  });

  it('a participant who does not manage reads the value and gets no controls', async () => {
    const root = mountIt({ read: ok(3600), canManage: false });
    await tick();
    expect(root.textContent).toMatch(/3[, ]?600/);
    expect(root.querySelector('form')).toBeNull();
    expect(root.querySelector('input')).toBeNull();
    expect(root.querySelector('button')).toBeNull();
    expect(root.textContent).toMatch(/Only whoever manages this App/);
  });

  it('a refused read leaves the setting absent', async () => {
    const root = mountIt({ read: { kind: 'hidden' }, canManage: false });
    await tick();
    expect(root.querySelector('section')).toBeNull();
  });

  it('a failed read says so and never shows the default or a form', async () => {
    const root = mountIt({ read: { kind: 'failed' }, canManage: true });
    await tick();
    expect(root.querySelector('[role="alert"]')?.textContent).toMatch(/couldn.t be loaded/);
    expect(root.querySelector('form')).toBeNull();
    expect(root.querySelector('input')).toBeNull();
  });

  it('a save says Saved, shows the stored value and leaves Save off (BLIND F2)', async () => {
    const props = reactiveProps<Record<string, unknown>>({ read: ok(1800), canManage: true });
    const root = mountIt(props);
    await tick();
    type(root, '900');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: {} }, {
      update: async () => {
        props.read = ok(900);
      },
    });
    await tick(3);
    expect(root.textContent).toContain('Saved.');
    expect(field(root).value).toBe('900');
    expect(root.querySelector('button[type="submit"]')!.getAttribute('aria-disabled')).toBe('true');
  });

  it('an unconfirmed save whose re-read holds the same number is Saved, however it was typed (BLIND F1)', async () => {
    resetNavigationCalls();
    const props = reactiveProps<Record<string, unknown>>({ read: ok(1800), canManage: true });
    const root = mountIt(props);
    await tick();
    type(root, '0900');
    navigationHooks.onInvalidateAll = () => {
      props.read = ok(900);
    };
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status: 502, data: { teamDarkWindowError: 'x', uncertain: true } });
    await tick(6);
    resetNavigationCalls();
    expect(root.textContent).toContain('Saved.');
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(field(root).value).toBe('900');
  });

  // jsdom does not blur a disabled control, so the attributes are pinned as well as the focus.
  it.each(['input[name="seconds"]', 'button[type="submit"]'])('%s keeps keyboard focus through a save (UX P2)', async (selector) => {
    const props = reactiveProps<Record<string, unknown>>({ read: ok(1800), canManage: true });
    const root = mountIt(props);
    await tick();
    type(root, '900');
    const control = root.querySelector<HTMLInputElement>(selector)!;
    control.focus();
    const deliver = await beginEnhanced(root.querySelector('form')!, {
      update: async () => {
        props.read = ok(900);
        await applyAction({ type: 'success', status: 200, data: {} });
      },
    });
    flushSync();
    const save = root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    expect(field(root).disabled).toBe(false);
    expect(field(root).readOnly).toBe(true);
    expect(save.disabled).toBe(false);
    expect(save.getAttribute('aria-disabled')).toBe('true');
    await deliver({ type: 'success', status: 200, data: {} });
    await tick(6);
    expect(document.activeElement).toBe(control);
  });

  it.each(['input[name="seconds"]', 'button[type="submit"]'])('%s keeps keyboard focus through a refusal (UX P2)', async (selector) => {
    const root = mountIt({ read: ok(1800), canManage: true });
    await tick();
    type(root, '5');
    const control = root.querySelector<HTMLInputElement>(selector)!;
    control.focus();
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status: 400, data: { teamDarkWindowError: 'No.' } });
    await tick(3);
    expect(root.querySelector('[role="alert"]')).not.toBeNull();
    expect(control.disabled).toBe(false);
    expect(document.activeElement).toBe(control);
  });

  it('a press with nothing changed, or while a save runs, is dropped', async () => {
    const root = mountIt({ read: ok(1800), canManage: true });
    await tick();
    const form = root.querySelector('form')!;
    expect((await submitEnhanced(form)).cancelled).toBe(true);
    type(root, '900');
    expect((await submitEnhanced(form)).cancelled).toBe(false);
    expect((await submitEnhanced(form)).cancelled).toBe(true);
  });

  it.each([
    [400, 'true'],
    [403, null],
  ])('a %i refusal is tied to the field (UX P2)', async (status, invalid) => {
    const root = mountIt({ read: ok(1800), canManage: true });
    await tick();
    type(root, '5');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status, data: { teamDarkWindowError: 'No.' } });
    await tick(3);
    const alert = root.querySelector('[role="alert"]')!;
    expect(alert.id).not.toBe('');
    expect(field(root).getAttribute('aria-describedby')!.split(' ')).toContain(alert.id);
    expect(field(root).getAttribute('aria-invalid')).toBe(invalid);
  });

  it('says that an alarm follows, and what the number means in time (UX P3)', async () => {
    const root = mountIt({ read: ok(1800), canManage: true });
    await tick();
    expect(root.textContent).toMatch(/An alarm is raised/);
    expect(root.textContent).toContain('1800 seconds, 30m');
    type(root, '7200');
    expect(root.textContent).toContain('7200 seconds, 2h');
    type(root, 'abc');
    expect(root.textContent).not.toMatch(/seconds, /);
    const reader = mountIt({ read: ok(3600), canManage: false });
    expect(reader.textContent).toContain('3600 seconds, 1h');
  });
});
