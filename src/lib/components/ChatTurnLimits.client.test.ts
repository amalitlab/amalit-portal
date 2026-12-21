/**
 * portal#3037: the chat limits editor. Seven fields, empty means unset, the platform maximum shown only where the server exposes it,
 * the QDE rule stated, a reason against the field a value is refused for, and the server's per-field refusal shown on that field.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import { navigationHooks, resetNavigationCalls } from '$lib/test/stubs/app-navigation';
import { resetWriteRecovery } from '$lib/write-recovery.svelte';
import { reactiveProps } from '$lib/test/reactive-props.svelte';
import ChatTurnLimits from './ChatTurnLimits.svelte';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); resetNavigationCalls(); resetWriteRecovery(); });
async function mountEditor(props: Record<string, unknown> = {}) {
  const m = mountComponent(ChatTurnLimits as never, { ownerId: 'a1', settings: null, maximums: null, action: '?/updateChatTurnLimits', ...props } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick();
  return m.target;
}
const field = (root: HTMLElement, k: string) => root.querySelector<HTMLInputElement>(`input[name="${k}"]`)!;
const save = (root: HTMLElement) => root.querySelector<HTMLButtonElement>('button[type="submit"]')!;
function type(el: HTMLInputElement, value: string) { el.value = value; el.dispatchEvent(new Event('input', { bubbles: true })); flushSync(); }
const KEYS = ['inputChars', 'historyMessages', 'historyChars', 'outputTokens', 'judgeOutputTokens', 'modelCallMs', 'requestMs'];

describe('ChatTurnLimits (portal#3037)', () => {
  it('lists the seven limits, empty when unset, never the two that stay unsettable', async () => {
    const root = await mountEditor();
    expect([...root.querySelectorAll('input')].map((i) => i.name)).toEqual(KEYS);
    // every field starts empty: the property, not only the attribute (an attribute count passes when the value is set through the property)
    expect([...root.querySelectorAll('input')].every((i) => i.value === '')).toBe(true);
    expect(root.querySelector('input[name="criterionChars"]')).toBeNull();
    for (const i of root.querySelectorAll('input')) expect(root.querySelector(`label[for="${i.id}"]`)).not.toBeNull();
  });
  // local F3 (portal#3504): a number input reads an incomplete entry such as '1e' as empty and would send a clear.
  it('takes text, so an incomplete number is refused instead of read as empty', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    expect([...root.querySelectorAll('input')].every((i) => i.type === 'text')).toBe(true);
    type(field(root, 'inputChars'), '1e');
    const { cancelled } = await submitEnhanced(root.querySelector('form')!);
    flushSync();
    expect(cancelled).toBe(true);
    expect(root.querySelector('#chatTurnLimit-inputCharsError')!.hasAttribute('hidden')).toBe(false);
  });
  it('shows the saved values and the lower-of-the-two rule', async () => {
    const root = await mountEditor({ settings: { inputChars: 500, requestMs: 9000 } });
    expect(field(root, 'inputChars').value).toBe('500');
    expect(field(root, 'requestMs').value).toBe('9000');
    expect(root.textContent).toMatch(/lower of the Agent’s and the App’s value applies/);
  });
  it('shows the platform maximum only for a limit the server exposes', async () => {
    const root = await mountEditor({ maximums: { inputChars: 8000 } });
    expect(root.textContent).toMatch(/Platform maximum 8000/);
    expect(root.textContent!.match(/Platform maximum/g)).toHaveLength(1);
    const none = await mountEditor({ maximums: null });
    expect(none.textContent).not.toMatch(/Platform maximum/);
  });
  it('offers Save only for a change, and a bad value is refused against its own field with nothing sent', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    expect(save(root).disabled).toBe(true);
    type(field(root, 'historyChars'), '0');
    expect(save(root).disabled).toBe(false);
    const { cancelled } = await submitEnhanced(root.querySelector('form')!);
    flushSync();
    expect(cancelled).toBe(true);
    expect(root.querySelector('#chatTurnLimit-historyChars')?.getAttribute('aria-invalid')).toBe('true');
    expect(root.querySelector<HTMLElement>('#chatTurnLimit-historyCharsError')!.hidden).toBe(false);
    expect(root.querySelector('#chatTurnLimit-inputCharsError')!.hasAttribute('hidden')).toBe(true);
  });
  it('shows the server refusal on the field it names', async () => {
    const root = await mountEditor();
    type(field(root, 'requestMs'), '99999999');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status: 400, data: { chatTurnLimitsFields: { requestMs: 'Enter a whole number from 1 up to the platform maximum, or leave it empty.' } } });
    flushSync();
    const err = root.querySelector<HTMLElement>('#chatTurnLimit-requestMsError')!;
    expect(err.hidden).toBe(false);
    expect(err.textContent).toMatch(/platform maximum/);
    expect(root.querySelector('#chatTurnLimit-inputCharsError')!.hasAttribute('hidden')).toBe(true);
  });

  // portal#3511 item 4: what the form posts and where.
  it('posts to the action it was given, with the text each field showed when the page loaded beside what the person typed', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    const form = root.querySelector('form')!;
    expect(form.getAttribute('action')).toBe('?/updateChatTurnLimits');
    expect(form.method).toBe('post');
    type(field(root, 'inputChars'), '600');
    const { cancelled, formData } = await submitEnhanced(form, true);
    expect(cancelled).toBe(false);
    expect(formData.get('inputChars')).toBe('600');
    expect(formData.get('was.inputChars')).toBe('500');
    for (const k of KEYS.filter((k) => k !== 'inputChars')) expect(formData.get(`was.${k}`)).toBe('');
  });
  it('a save that went through says Saved and leaves nothing typed over the saved value', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '600');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: { chatTurnLimitsSaved: true } });
    flushSync();
    expect(root.textContent).toMatch(/Saved\./);
    expect(root.textContent).not.toMatch(/Not saved/);
  });
  it.each([
    [403, 'Only whoever manages this agent can change this.'],
    [404, 'This agent is not available to you.'],
  ])('shows the %s refusal as the form\'s own error and unlocks the form', async (status, text) => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '600');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status, data: { chatTurnLimitsError: text } });
    flushSync();
    expect(root.querySelector('[role=alert]:not([hidden])')!.textContent).toBe(text);
    expect(field(root, 'inputChars').disabled).toBe(false);
    expect(field(root, 'inputChars').value).toBe('600');
  });
  it('a save whose outcome is unknown locks the form and never says Saved', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '600');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'failure', status: 502, data: { chatTurnLimitsError: 'Couldn’t confirm the save; checking…', uncertain: true } });
    flushSync();
    expect(root.textContent).not.toMatch(/Saved\./);
    expect(root.textContent).toMatch(/Couldn’t confirm the save/);
    expect(field(root, 'inputChars').disabled).toBe(true);
    // and once the reload has landed it still does not claim the change went through
    await tick(); await tick();
    flushSync();
    expect(root.textContent).not.toMatch(/Saved\./);
    expect(root.textContent).toMatch(/Couldn’t confirm the save/);
  });
  // portal#3511 item 5: a signed-out answer is followed to sign-in, never shown as a failed save.
  it('follows a redirect result instead of showing Not saved', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '600');
    let updated = 0;
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'redirect', status: 303, location: '/signin?redirect=%2Fapp' } as never, { update: async () => { updated++; } });
    flushSync();
    expect(updated).toBe(1);
    expect(root.textContent).not.toMatch(/Not saved/);
    expect(root.querySelector('[role=alert]:not([hidden])')).toBeNull();
  });
  // portal#3511 item 10: the reload worked but shows other values than were written; that is not "could not reload".
  it('says the page reloaded and shows other values, not that it could not reload', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '600');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: { chatTurnLimitsSaved: true } });
    await tick(); await tick();
    flushSync();
    expect(root.textContent).not.toMatch(/could not reload/i);
    expect(root.querySelector('div[role=alert] p')!.textContent)
      .toBe('The page reloaded and shows other values than the ones you saved, so they may have been changed since. Check them before relying on what it shows.');
  });
  // portal#3520: a page that already reloaded must not tell the person to reload it.
  it('does not ask for a reload after saying the page reloaded', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '600');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: { chatTurnLimitsSaved: true } });
    await tick(); await tick();
    flushSync();
    expect(root.querySelector('div[role=alert] p')!.textContent).not.toMatch(/reload the page/i);
  });
  // portal#3511 item 8: milliseconds are what the server stores; a maximum of 45000 is also said in seconds.
  it('says a time maximum in seconds too, and no other maximum', async () => {
    const root = await mountEditor({ maximums: { inputChars: 8000, modelCallMs: 45000, requestMs: 60000 } });
    expect(root.querySelector('#chatTurnLimit-modelCallMsHelp')!.textContent).toMatch(/Platform maximum 45000 \(45 s\)/);
    expect(root.querySelector('#chatTurnLimit-requestMsHelp')!.textContent).toMatch(/Platform maximum 60000 \(60 s\)/);
    expect(root.querySelector('#chatTurnLimit-inputCharsHelp')!.textContent).not.toMatch(/\(\d+ s\)/);
  });
  // portal#3511 item 10: the unit and maximum sit beside the field and drop under it on a phone instead of running past it. jsdom has no layout,
  // so the structure that lets them wrap is what is pinned: one text block holding both, a sibling of the input in the same row; the wrapping
  // itself is the browser pass (portal#3520, replacing a pin on the `flex-wrap` class name).
  it('keeps the unit and the maximum together in one block beside the field, so the block wraps as a whole', async () => {
    const root = await mountEditor({ maximums: { requestMs: 60000 } });
    const input = root.querySelector('#chatTurnLimit-requestMs')!;
    const help = root.querySelector('#chatTurnLimit-requestMsHelp')!;
    expect(help.parentElement).toBe(input.parentElement);
    expect(help.textContent).toMatch(/milliseconds · Platform maximum 60000/);
    expect(input.contains(help)).toBe(false);
  });

  // portal#3520: text that differs but means the same value is not a change.
  it('saving 0500 over 500 sends nothing and says there is nothing to save', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '0500');
    expect(save(root).disabled).toBe(false);
    const { cancelled } = await submitEnhanced(root.querySelector('form')!);
    flushSync();
    expect(cancelled).toBe(true);
    expect(root.textContent).toMatch(/No changes to save\./);
    expect(root.querySelector('[role=alert]:not([hidden])')).toBeNull();
    expect(field(root, 'inputChars').value).toBe('500');
  });
  it('shows the same line when the server found nothing to write', async () => {
    const root = await mountEditor({ settings: { inputChars: 500 } });
    type(field(root, 'inputChars'), '600');
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: { chatTurnLimitsUnchanged: true } });
    flushSync();
    expect(root.textContent).toMatch(/No changes to save\./);
    expect(root.textContent).not.toMatch(/Saved\./);
  });
  // portal#3520: the stale check compares against what the server wrote (the merge), not the form's own parse.
  it('a correct save over a concurrent change to a field the person did not edit shows no stale warning', async () => {
    const props = reactiveProps({ ownerId: 'a1', settings: { inputChars: 500, requestMs: 8000 } as unknown, maximums: null, action: '?/updateChatTurnLimits' });
    const m = mountComponent(ChatTurnLimits as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick();
    const root = m.target;
    type(field(root, 'inputChars'), '600');
    // another client set requestMs to 9000 meanwhile; the server merged it, and the reload shows exactly what was written
    navigationHooks.onInvalidateAll = () => { props.settings = { inputChars: 600, requestMs: 9000 }; };
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: { chatTurnLimitsSaved: true, chatTurnLimits: { inputChars: 600, requestMs: 9000 } } });
    await tick(3);
    flushSync();
    expect(root.querySelector('div[role=alert]')).toBeNull();
    expect(root.textContent).not.toMatch(/reloaded/i);
    expect(root.textContent).toMatch(/Saved\./);
  });
  // portal#3520, BLIND delta N3: a null answer means the server holds nothing, so that is what the reload is checked against.
  it('a null answer after a save: no warning when the reload shows nothing set, a warning when it shows what was sent', async () => {
    for (const [reloadShows, warns] of [[null, false], [{ inputChars: 600 }, true]] as const) {
      const props = reactiveProps({ ownerId: `n${warns}`, settings: { inputChars: 500 } as unknown, maximums: null, action: '?/updateChatTurnLimits' });
      const m = mountComponent(ChatTurnLimits as never, props as never) as Mounted<Record<string, unknown>>;
      mounted.push(m);
      await tick();
      type(field(m.target, 'inputChars'), '600');
      navigationHooks.onInvalidateAll = () => { props.settings = reloadShows; };
      await submitEnhancedWithResult(m.target.querySelector('form')!, { type: 'success', status: 200, data: { chatTurnLimitsSaved: true, chatTurnLimits: null } });
      await tick(3);
      flushSync();
      expect(m.target.querySelector('div[role=alert]') !== null).toBe(warns);
    }
  });
  it('still warns when the reload shows something other than what the server wrote', async () => {
    const props = reactiveProps({ ownerId: 'a1', settings: { inputChars: 500 } as unknown, maximums: null, action: '?/updateChatTurnLimits' });
    const m = mountComponent(ChatTurnLimits as never, props as never) as Mounted<Record<string, unknown>>;
    mounted.push(m);
    await tick();
    const root = m.target;
    type(field(root, 'inputChars'), '600');
    navigationHooks.onInvalidateAll = () => { props.settings = { inputChars: 700 }; };
    await submitEnhancedWithResult(root.querySelector('form')!, { type: 'success', status: 200, data: { chatTurnLimitsSaved: true, chatTurnLimits: { inputChars: 600 } } });
    await tick(3);
    flushSync();
    expect(root.querySelector('div[role=alert]')!.textContent).toMatch(/reloaded/i);
  });
});
