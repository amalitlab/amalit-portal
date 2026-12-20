/**
 * portal#3037 (hadron-server#6103): the Agent's Settings tab offers the chat limits editor to whoever manages the Agent and to no one else,
 * with the saved values and the platform maximums the loader read.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { resetStubPage } from '$lib/test/stubs/app-stores';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); resetStubPage(); });

async function mountSettings(canManage: boolean | undefined, over: Record<string, unknown> = {}) {
  const data = { ...(await pageData('a', null, { chatTurnLimits: { inputChars: 500 } })), canManageAgent: canManage, chatTurnLimitMaximums: { inputChars: 8000 }, ...over };
  const m = mountComponent(Page as never, { data, form: null } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  [...m.target.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Settings')!.click();
  flushSync();
  return m.target;
}
const editor = (root: HTMLElement) => root.querySelector<HTMLFormElement>('form[action="?/updateChatTurnLimits"]');

describe('Agent Settings: chat limits (portal#3037)', () => {
  it('a manager gets the editor with the saved values and the maximums', async () => {
    const form = editor(await mountSettings(true));
    expect(form).not.toBeNull();
    expect(form!.querySelector<HTMLInputElement>('input[name="inputChars"]')!.value).toBe('500');
    expect(form!.textContent).toMatch(/Platform maximum 8000/);
    expect(form!.querySelectorAll('input').length).toBe(7);
  });
  it('someone who may not manage the Agent sees no editor', async () => {
    expect(editor(await mountSettings(false))).toBeNull();
    expect(editor(await mountSettings(undefined))).toBeNull();
  });
  it('shows no maximum when the server does not expose them', async () => {
    expect(editor(await mountSettings(true, { chatTurnLimitMaximums: null }))!.textContent).not.toMatch(/Platform maximum/);
  });
});
