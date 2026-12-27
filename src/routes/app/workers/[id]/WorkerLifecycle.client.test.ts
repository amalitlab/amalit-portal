import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, type Mounted } from '$lib/test/mountComponent';
import { beginEnhanced } from '$lib/test/stubs/app-forms';
import { navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { resetWriteRecovery } from '$lib/write-recovery.svelte';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import WorkerLifecycle from './WorkerLifecycle.svelte';

// amalit-portal#3041: the worker page's lifecycle control, shown to whoever may see the working state, with buttons only for an App manager.
const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); resetNavigationCalls(); resetWriteRecovery(); });
const mount = (props: Record<string, unknown>) => {
  const m = mountComponent(WorkerLifecycle as never, { ownerId: 'w1', canManage: true, ...props } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m.target;
};
const button = (root: HTMLElement, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent!.trim() === text) as HTMLButtonElement | undefined;
const FOLLOWS = { override: null, agent: 'LONG_LIVED' };
const OVERRIDE = { override: 'SHORT_LIVED', agent: 'LONG_LIVED' };
const ok = { type: 'success' as const, status: 200, data: {} };

describe('what the control says', () => {
  it('shows nothing when the working state is withheld', () => {
    expect(mount({ info: null }).textContent!.trim()).toBe('');
  });
  it('a worker that follows its Agent says the Agent lifecycle and where it comes from', () => {
    const t = mount({ info: FOLLOWS }).textContent!;
    expect(t).toContain('Lifecycle');
    expect(t).toContain('Long-lived');
    expect(t).toMatch(/from its Agent/i);
  });
  it('an override says it is set on this worker, and what the Agent would give', () => {
    const t = mount({ info: OVERRIDE }).textContent!;
    expect(t).toContain('Short-lived');
    expect(t).toMatch(/set on this worker/i);
    expect(t).toMatch(/Agent.*long-lived/i);
  });
  it('an Agent that did not resolve is not given a lifecycle', () => {
    const t = mount({ info: { override: null, agent: null } }).textContent!;
    expect(t).toMatch(/follows its Agent/i);
    expect(t).not.toContain('Long-lived');
    expect(t).not.toContain('Short-lived');
  });
});

describe('who may change it', () => {
  it('a non-manager sees the state and no buttons or form', () => {
    const root = mount({ info: OVERRIDE, canManage: false });
    expect(root.textContent).toContain('Short-lived');
    expect(root.querySelector('button')).toBeNull();
    expect(root.querySelector('form')).toBeNull();
  });
  it('a retired worker has no buttons', () => {
    const root = mount({ info: OVERRIDE, retired: true });
    expect(root.querySelector('button')).toBeNull();
  });
  it('Clear is offered only while an override is set', () => {
    expect(button(mount({ info: FOLLOWS }), 'Clear')).toBeUndefined();
    expect(button(mount({ info: OVERRIDE }), 'Clear')).toBeDefined();
  });
});

describe('changing it', () => {
  it('Change… opens a choice of the two lifecycles with the effective one chosen, and Save posts it to the action', () => {
    const root = mount({ info: OVERRIDE });
    button(root, 'Change…')!.click();
    flushSync();
    const radios = [...root.querySelectorAll('input[type="radio"][name="lifecycle"]')] as HTMLInputElement[];
    expect(radios.map((r) => r.value).sort()).toEqual(['LONG_LIVED', 'SHORT_LIVED']);
    expect(radios.find((r) => r.checked)!.value).toBe('SHORT_LIVED');
    const form = root.querySelector('form[action="?/setLifecycle"]')!;
    expect(form).not.toBeNull();
    expect(button(root, 'Save')).toBeDefined();
    button(root, 'Cancel')!.click();
    flushSync();
    expect(root.querySelector('input[type="radio"]')).toBeNull();
  });
  it('Clear posts an empty lifecycle to the same action', () => {
    const root = mount({ info: OVERRIDE });
    const form = button(root, 'Clear')!.closest('form')!;
    expect(form.getAttribute('action')).toBe('?/setLifecycle');
    expect((form.querySelector('input[name="lifecycle"]') as HTMLInputElement).value).toBe('');
  });
  it('after a committed write whose reload fails the old lifecycle is not shown as current', async () => {
    const root = mount({ info: FOLLOWS });
    button(root, 'Change…')!.click();
    flushSync();
    (root.querySelector('input[type="radio"][value="SHORT_LIVED"]') as HTMLInputElement).click();
    flushSync();
    const deliver = await beginEnhanced(root.querySelector('form')!);
    navigationHooks.onInvalidateAll = () => { throw new Error('reload failed'); };
    await deliver(ok);
    flushSync();
    expect(root.textContent).not.toMatch(/from its Agent/i);
    expect(root.textContent).toMatch(/unknown/i);
  });
  it('after a committed write whose reload shows it, the new lifecycle is current and nothing warns', async () => {
    const props = reactiveProps({ ownerId: 'w1', canManage: true, info: FOLLOWS as { override: string | null; agent: string | null } });
    const m = mountComponent(WorkerLifecycle as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    const root = m.target;
    button(root, 'Change…')!.click();
    flushSync();
    (root.querySelector('input[type="radio"][value="SHORT_LIVED"]') as HTMLInputElement).click();
    flushSync();
    const deliver = await beginEnhanced(root.querySelector('form')!);
    // The reload brings the worker back with the lifecycle that was written.
    navigationHooks.onInvalidateAll = () => { props.info = { override: 'SHORT_LIVED', agent: 'LONG_LIVED' }; };
    await deliver(ok);
    flushSync();
    expect(root.textContent).toMatch(/Short-lived, set on this worker/);
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.textContent).not.toMatch(/unknown/i);
    expect(button(root, 'Change…')!.disabled).toBe(false);
  });
});
