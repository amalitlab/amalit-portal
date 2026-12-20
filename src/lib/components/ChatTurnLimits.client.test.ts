/**
 * portal#3037: the chat limits editor. Seven fields, empty means unset, the platform maximum shown only where the server exposes it,
 * the QDE rule stated, a reason against the field a value is refused for, and the server's per-field refusal shown on that field.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhanced, submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import ChatTurnLimits from './ChatTurnLimits.svelte';

const mounted: Mounted<Record<string, unknown>>[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });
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
    expect(root.querySelectorAll('input[value]:not([value=""])').length).toBe(0);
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
});
