/**
 * portal#3633 (P3 follow-up to #3629): sorting the picker while an exact lookup is on screen keeps the lookup. The
 * answer to "this handle" is not a list in an order; the new order is for the list behind it, which is read again, in
 * that order, when the reader goes back to it.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync } from 'svelte';
import { mountComponent, tick } from '$lib/test/mountComponent';
import { clickHeader } from '$lib/test/sortHeader';
import SelectTask from './SelectTask.svelte';

const mounted: { unmount: () => void }[] = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); vi.unstubAllGlobals(); });
const choice = (id: string) => ({ id, appId: 'app', title: `Title ${id}`, handle: `AT1.${id.length}`, status: 'PENDING' });
const answer = (items: unknown[], hasMore = false) => ({ ok: true, json: async () => ({ kind: 'ok', value: { items, hasMore } }) });
const button = (root: HTMLElement, label: string) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === label)!;

async function lookedUp() {
  const fetch = vi.fn()
    .mockResolvedValueOnce(answer([choice('listed')]))
    .mockResolvedValueOnce(answer([choice('exact')]))
    .mockResolvedValue(answer([choice('resorted')]));
  vi.stubGlobal('fetch', fetch);
  const m = mountComponent(SelectTask, { appId: 'app', open: true, onselect: vi.fn() }); mounted.push(m); await tick(5);
  const input = m.target.querySelector<HTMLInputElement>('input')!;
  input.value = 'AT9.9'; input.dispatchEvent(new Event('input', { bubbles: true })); await tick();
  button(m.target, 'Look up').click(); await tick(5);
  expect(m.target.textContent).toContain('Title exact');
  return { m, fetch };
}

describe('SelectTask: sorting while a lookup is displayed', () => {
  it('keeps the lookup and asks the server for nothing', async () => {
    const { m, fetch } = await lookedUp();
    clickHeader(m.target, 'Task'); await tick(5);
    expect(m.target.textContent).toContain('Title exact');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads the list again, in the new order, when the reader goes back to it', async () => {
    const { m, fetch } = await lookedUp();
    clickHeader(m.target, 'Task'); await tick(5);
    button(m.target, 'Browse loaded tasks').click(); flushSync(); await tick(5);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(String(fetch.mock.calls[2][0])).toContain('sort=title');
    expect(m.target.textContent).toContain('Title resorted');
    expect(m.target.textContent).not.toContain('Title exact');
  });

  it('going back with the order unchanged keeps the list that was loaded', async () => {
    const { m, fetch } = await lookedUp();
    button(m.target, 'Browse loaded tasks').click(); flushSync(); await tick(5);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(m.target.textContent).toContain('Title listed');
  });
});
