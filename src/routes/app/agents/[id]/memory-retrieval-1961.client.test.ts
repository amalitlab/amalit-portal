/**
 * portal#1961: each attached memory's row shows whether the chatbot answers from it and lets a manager set and clear that
 * (amalit-server#3951). The row's form carries the memory and the value it would write; a refusal is shown as the server worded it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { mountComponent, tick, type Mounted } from '$lib/test/mountComponent';
import { submitEnhancedWithResult } from '$lib/test/stubs/app-forms';
import Page from './+page.svelte';
import { pageData } from './page-fixture';

const mounted: Array<Mounted<Record<string, unknown>>> = [];
afterEach(() => { while (mounted.length) mounted.pop()!.unmount(); });

const item = (id: string, name: string, retrieval: boolean) => ({
  id: `item-${id}`, role: 'read', retrieval, memory: { id, name, urn: `hrn:mem:example.test:${id}`, class: 'PRIVATE', vectorIndexEnabled: false },
});
async function open(form: unknown = null) {
  const m = mountComponent(Page as never, {
    data: await pageData('a', { mentionOnly: false }, { memoryItems: [item('mem-1', 'Alpha', true), item('mem-2', 'Bravo', false)] }),
    form,
  } as never) as Mounted<Record<string, unknown>>;
  mounted.push(m);
  await tick(2);
  [...m.target.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === 'Memories')!.click();
  await tick(2);
  return m;
}
// Each row carries the control twice: in its own column (md and up) and under the name (below md), so a phone does not scroll to it.
const place = (m: Mounted<Record<string, unknown>>, where: 'column' | 'inline') => [...m.target.querySelectorAll<HTMLFormElement>(`[data-retrieval="${where}"] form[action="?/setMemoryRetrieval"]`)];
const forms = (m: Mounted<Record<string, unknown>>) => place(m, 'column');
const val = (f: HTMLFormElement, n: string) => f.querySelector<HTMLInputElement>(`input[name="${n}"]`)!.value;

describe('agent Memories: the chatbot mark (#1961)', () => {
  it('shows, on each row, whether the chatbot searches the memory', async () => {
    const m = await open();
    const rows = forms(m).map((f) => f.closest('tr')!);
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toMatch(/Searched/);
    expect(rows[0]!.textContent).not.toMatch(/Not searched/);
    expect(rows[1]!.textContent).toMatch(/Not searched/);
    // The row still shows the memory once, with its URN chip.
    expect(rows[0]!.textContent!.replace(/\s+/g, '')).toContain('hrn:mem:example.test:mem-1');
  });
  it('sets the mark: the unmarked row\'s form writes true for that memory', async () => {
    const m = await open();
    const f = forms(m)[1]!;
    expect([val(f, 'memoryId'), val(f, 'retrieval')]).toEqual(['mem-2', 'true']);
    expect(f.querySelector('button')!.textContent?.trim()).toBe('Search');
    expect(f.querySelector('button')!.getAttribute('aria-label')).toBe('Let the chatbot search Bravo');
  });
  it('clears the mark: the marked row\'s form writes false for that memory', async () => {
    const m = await open();
    const f = forms(m)[0]!;
    expect([val(f, 'memoryId'), val(f, 'retrieval')]).toEqual(['mem-1', 'false']);
    expect(f.querySelector('button')!.textContent?.trim()).toBe('Stop');
    expect(f.querySelector('button')!.getAttribute('aria-label')).toBe('Stop the chatbot searching Alpha');
  });
  it('shows a refusal as the server worded it, under that row only', async () => {
    const m = await open();
    const [first, second] = forms(m);
    await submitEnhancedWithResult(second!, { type: 'failure', status: 403, data: { retrievalError: 'Only the Agent’s manager can change this.', retrievalMemoryId: 'mem-2' } });
    await tick(2);
    expect(second!.closest('td')!.querySelector('[role="alert"]')?.textContent?.trim()).toBe('Only the Agent’s manager can change this.');
    expect(first!.closest('td')!.querySelector('[role="alert"]')).toBeNull();
  });
  // portal#3805 item 3: at a phone width the mark sits under the memory's name, not in a column that scrolls off-screen.
  it('also offers the control under the name for a narrow screen, with the same values', async () => {
    const m = await open();
    const inline = place(m, 'inline');
    expect(inline).toHaveLength(2);
    expect(inline.map((f) => [val(f, 'memoryId'), val(f, 'retrieval')])).toEqual([['mem-1', 'false'], ['mem-2', 'true']]);
    expect(inline[0]!.closest('td')!.querySelector('a[href="/app/memories/mem-1"]')).not.toBeNull();
    expect(inline[0]!.closest('[data-retrieval]')!.className).toContain('md:hidden');
    expect(forms(m)[0]!.closest('[data-retrieval]')!.className).toContain('hidden md:block');
    await submitEnhancedWithResult(inline[1]!, { type: 'failure', status: 403, data: { retrievalError: 'No.', retrievalMemoryId: 'mem-2' } });
    await tick(2);
    expect(inline[1]!.closest('td')!.querySelector('[role="alert"]')?.textContent?.trim()).toBe('No.');
  });
  // portal#3805 item 4: a plain post (no JavaScript) comes back as the page's form data; the row it names shows the refusal.
  it('shows a refusal that came back as the page form data, on that row only', async () => {
    const m = await open({ retrievalError: 'Only someone who manages this agent can change what the chatbot searches.', retrievalMemoryId: 'mem-2' });
    // Both placements (column and under the name) show it on the named row only.
    for (const where of ['column', 'inline'] as const) {
      const [first, second] = place(m, where);
      expect(second!.closest('td')!.querySelector(`[data-retrieval="${where}"] [role="alert"]`)?.textContent?.trim()).toBe('Only someone who manages this agent can change what the chatbot searches.');
      expect(first!.closest('td')!.querySelector(`[data-retrieval="${where}"] [role="alert"]`)).toBeNull();
    }
  });
  it('explains the mark once, as helper text', async () => {
    const m = await open();
    expect(m.target.textContent).toContain('The chatbot answers from the memories marked Searched');
  });
});
