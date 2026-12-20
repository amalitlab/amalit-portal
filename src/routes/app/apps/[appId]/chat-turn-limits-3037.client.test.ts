/**
 * portal#3037 (hadron-server#6103): the App's Settings tab offers the chat limits editor to whoever manages the App and to no one else,
 * with the saved values and the platform maximums the loader read.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { reactiveProps } from '$lib/test/reactiveProps.svelte';
import { setStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { pageData } from './app-page.fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); window.history.replaceState({}, '', '/'); });

async function mountSettings(dataOver: Record<string, unknown>, appOver: Record<string, unknown> = {}) {
  const url = '/app/apps/a1?tab=settings&section=chat-turn-limits';
  setStubPage(`https://example.test${url}`, { appId: 'a1' });
  window.history.replaceState({}, '', url);
  const base = await pageData();
  const data = { ...base, app: { ...base.app, organizationId: 'o1', description: null, role: 'OWNER', ...appOver }, initialTab: 'settings', ...dataOver };
  const m = mountComponent(Page as never, reactiveProps<Record<string, unknown>>({ data, form: null }) as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(3);
  return m.target;
}
const editor = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action="?/updateChatTurnLimits"]');

describe('App Settings: chat limits (portal#3037)', () => {
  it('a manager gets the editor with the saved values and the maximums', async () => {
    const root = await mountSettings({ canManageApp: true, chatTurnLimitMaximums: { requestMs: 120000 } }, { chatTurnLimits: { requestMs: 30000 } });
    const form = editor(root);
    expect(form).not.toBeNull();
    expect(form!.querySelector<HTMLInputElement>('input[name="requestMs"]')!.value).toBe('30000');
    expect(form!.textContent).toMatch(/Platform maximum 120000/);
    expect(form!.querySelectorAll('input').length).toBe(7);
  });
  it('someone who may not manage the App sees no editor', async () => {
    const root = await mountSettings({ canManageApp: false, chatTurnLimitMaximums: null }, { chatTurnLimits: { requestMs: 30000 } });
    expect(editor(root)).toBeNull();
    expect(root.querySelector('input[name="requestMs"]')).toBeNull();
  });
  // blind F1 (portal#3504): null reads the same for "none set" and "withheld", and a save replaces all seven.
  it('offers no editor over a withheld view, even when canManageApp says true', async () => {
    const root = await mountSettings({ canManageApp: true, chatTurnLimitMaximums: null }, { sweepMode: null, chatTurnLimits: null });
    expect(editor(root)).toBeNull();
  });
});
