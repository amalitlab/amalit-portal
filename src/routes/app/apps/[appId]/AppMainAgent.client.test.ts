/**
 * portal#3797 (amalit-server#8875, #9011) — the App's main Agent, mounted. An App can have none; a manager names one from the
 * shared picker (never typed); everyone else sees the Agent or nothing; the server's refusal shows as it came back.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import AppMainAgent from './AppMainAgent.svelte';

const ALPHA = { id: 'ag-a', urn: 'ama:agent:acme.com:alpha', name: 'Alpha' };
const BETA = { id: 'ag-b', urn: 'ama:agent:acme.com:beta', name: 'Beta' };

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => {
  while (mounted.length) mounted.pop()!.unmount();
  vi.restoreAllMocks();
});
function mountIt(props: { mainAgent: typeof ALPHA | null; agents: typeof ALPHA[]; canManage: boolean }) {
  const m = mountComponent(AppMainAgent as never, props as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  return m.target;
}
const button = (root: HTMLElement, text: string) => [...root.querySelectorAll('button')].find((b) => b.textContent!.trim() === text);
const form = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action="?/setMainAgent"]')!;

describe('the App’s main Agent (portal#3797)', () => {
  it('shows the main Agent by name with its URN, and offers Change… to a manager', async () => {
    const root = mountIt({ mainAgent: ALPHA, agents: [ALPHA, BETA], canManage: true });
    await tick();
    expect(root.querySelector('[data-testid="main-agent-name"]')!.textContent).toBe('Alpha');
    expect(root.textContent).toContain('acme.com:alpha');
    expect(button(root, 'Change…')).toBeDefined();
    expect(button(root, 'Set main Agent')).toBeUndefined();
  });

  it('renders an App with no main Agent: says so, and offers Set main Agent to a manager', async () => {
    const root = mountIt({ mainAgent: null, agents: [ALPHA, BETA], canManage: true });
    await tick();
    expect(root.querySelector('[data-testid="main-agent-none"]')!.textContent).toBe('This App has no main Agent.');
    expect(root.querySelector('a')).toBeNull();
    expect(button(root, 'Set main Agent')).toBeDefined();
  });

  it('shows someone who cannot manage no control, and nothing at all when there is no main Agent to show', async () => {
    const a = mountIt({ mainAgent: ALPHA, agents: [ALPHA, BETA], canManage: false });
    await tick();
    expect(button(a, 'Change…')).toBeUndefined();
    expect(button(a, 'Set main Agent')).toBeUndefined();
    expect(a.querySelector('form')).toBeNull();
    const b = mountIt({ mainAgent: null, agents: [ALPHA], canManage: false });
    await tick();
    expect(b.querySelector('section')).toBeNull();
  });

  it('with no other installed Agent there is nothing to pick: the control is absent and says what to do', async () => {
    const root = mountIt({ mainAgent: ALPHA, agents: [ALPHA], canManage: true });
    await tick();
    expect(button(root, 'Change…')).toBeUndefined();
    const none = mountIt({ mainAgent: null, agents: [], canManage: true });
    await tick();
    expect(none.textContent).toContain('Link an Agent below, then set it as the main Agent.');
    expect(button(none, 'Set main Agent')).toBeUndefined();
  });

  it('offers every installed Agent but the main one, and sends the picked Agent’s id', async () => {
    const submit = vi.spyOn(HTMLFormElement.prototype, 'requestSubmit').mockImplementation(() => {});
    const root = mountIt({ mainAgent: ALPHA, agents: [ALPHA, BETA], canManage: true });
    await tick();
    button(root, 'Change…')!.click();
    await tick(3);
    const doc = root.ownerDocument;
    expect(doc.querySelector('button[aria-label*="Alpha"]')).toBeNull();
    doc.querySelector<HTMLButtonElement>('button[aria-label*="Beta"]')!.click();
    await tick(3);
    expect((form(root).querySelector('input[name="agentId"]') as HTMLInputElement).value).toBe('ag-b');
    expect(submit).toHaveBeenCalledTimes(1);
  });

  it('shows the server’s refusal in words, and a success as a status', async () => {
    const root = mountIt({ mainAgent: null, agents: [ALPHA], canManage: true });
    await tick();
    await submitEnhancedWithResult(form(root), { type: 'failure', status: 409, data: { mainAgentError: 'This App is uninstalled, so its main Agent can’t be changed. Reinstall it first.' } });
    flushSync();
    expect(root.querySelector('[role="alert"]')!.textContent).toBe('This App is uninstalled, so its main Agent can’t be changed. Reinstall it first.');
    await submitEnhancedWithResult(form(root), { type: 'success', status: 200, data: { mainAgentSaved: 'ag-a' } });
    flushSync();
    expect(root.querySelector('[role="alert"]')).toBeNull();
    expect(root.textContent).toContain('Main Agent changed.');
  });
});
